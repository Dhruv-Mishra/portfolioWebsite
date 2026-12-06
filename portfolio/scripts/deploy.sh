#!/bin/bash
#===============================================================================
#
#          FILE: deploy.sh
#
#         USAGE: sudo ./deploy.sh [OPTIONS]
#                sudo deployWebsite [OPTIONS]                    (via symlink, legacy)
#                sudo bash /path/to/release/.deploy/deploy.sh \
#                         --release-dir /path/to/release \
#                         --sha <git-sha> \
#                         --site portfolio                        (artifact mode)
#                sudo bash /tmp/deploy-kit/deploy.sh \
#                         --image ghcr.io/owner/repo@sha256:... \
#                         --sha <git-sha> \
#                         --site portfolio                        (image mode)
#
#   DESCRIPTION: Production deployment for a Next.js website.
#                Supports two modes:
#
#                1. IMAGE MODE (--image / --sha):
#                   Pulls an immutable Docker image, extracts nginx-visible
#                   static assets from that image into /opt/portfolio/current,
#                   and runs the app container under systemd. This is the
#                   containerized production path for new VMs.
#
#                2. ARTIFACT MODE (--release-dir / --sha):
#                   A pre-built standalone bundle is already on disk (shipped
#                   via GitHub Actions artifact + scp). Skips git / npm / build
#                   entirely. Uses /opt/portfolio/{config,releases,current}
#                   layout with atomic symlink swap and health-check-gated
#                   rollback. Kept as a non-Docker fallback.
#
#                3. LEGACY MODE (no --release-dir / --image):
#                   Full git pull + npm ci + next build on the VM. Kept as a
#                   safety net for emergency recovery; not the normal path.
#
#       OPTIONS:
#                --release-dir DIR   [artifact] Path to extracted bundle
#                --image IMAGE       [image]    Immutable Docker image ref
#                --sha SHA           [image/artifact] Git SHA identifying this build
#                --site NAME         Site config to use (default: portfolio)
#                --skip-git          [legacy]   Skip git pull
#                --skip-deps         [legacy]   Skip npm ci
#                --skip-build        [legacy]   Skip npm ci + next build
#                --skip-nginx        Skip nginx config update
#                --rollback          Roll back to the newest previous release
#                --rollback-to SHA   Roll back by retained source Git SHA prefix
#                --force             [legacy]   Deploy with uncommitted changes
#                --help              Show help
#
#      REQUIRES: /etc/deploy/machine.conf
#                /etc/deploy/sites/<site>.conf
#
#       VERSION: 4.0.0
#       UPDATED: 2026-04-18  v4: artifact-based deploys with /opt/portfolio
#                            layout, atomic swap, health-gated rollback.
#                            Legacy git-based mode retained as safety net.
#
#===============================================================================

set -euo pipefail

readonly SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

#===============================================================================
# CONFIG LOADING
#===============================================================================

readonly MACHINE_CONF="/etc/deploy/machine.conf"

# Extract --site early (needed to locate site config before full arg parsing)
_SITE_NAME="portfolio"
_prev=""
for _arg in "$@"; do
    if [[ "${_prev}" == "--site" ]]; then
        _SITE_NAME="${_arg}"
    fi
    _prev="${_arg}"
done
readonly SITE_NAME="${_SITE_NAME}"
readonly SITE_CONF="/etc/deploy/sites/${SITE_NAME}.conf"

migrate_legacy_production_branch_config() {
    if [[ "${SITE_NAME}" != "portfolio" ]] || [[ ! -f "${SITE_CONF}" ]]; then
        return 0
    fi
    if [[ "$(id -u)" -ne 0 ]]; then
        return 0
    fi

    local branch=""
    branch=$(awk -F= '$1 == "GIT_BRANCH" { value=$2; gsub(/^[ \t\"]+|[ \t\"]+$/, "", value); print value; exit }' "${SITE_CONF}" 2>/dev/null || true)
    if [[ "${branch}" != "master" ]]; then
        return 0
    fi

    local backup="${SITE_CONF}.bak.$(date -u +%Y%m%d%H%M%S)"
    echo "Migrating legacy production GIT_BRANCH=master to deployed/production in ${SITE_CONF} (backup: ${backup})"
    cp "${SITE_CONF}" "${backup}"
    if grep -q '^GIT_BRANCH=' "${SITE_CONF}"; then
        sed -i 's|^GIT_BRANCH=.*|GIT_BRANCH="deployed/production"|' "${SITE_CONF}"
    else
        printf '\nGIT_BRANCH="deployed/production"\n' >> "${SITE_CONF}"
    fi
}

migrate_legacy_production_branch_config

# Load machine config
if [[ -f "${MACHINE_CONF}" ]]; then
    # shellcheck source=/dev/null
    source "${MACHINE_CONF}"
fi

# Load site config
if [[ -f "${SITE_CONF}" ]]; then
    # shellcheck source=/dev/null
    source "${SITE_CONF}"
else
    echo "ERROR: Site config not found: ${SITE_CONF}"
    echo ""
    echo "Create it from the example:"
    echo "  sudo cp ${SCRIPT_DIR}/portfolio.conf.example /etc/deploy/sites/${SITE_NAME}.conf"
    echo "  sudo nano /etc/deploy/sites/${SITE_NAME}.conf"
    exit 1
fi

#===============================================================================
# CONFIGURATION (all overridable via /etc/deploy/ config files)
#===============================================================================

# Identity
readonly DOMAIN="${DOMAIN:?DOMAIN not set in ${SITE_CONF}}"
readonly SERVICE_NAME="${SERVICE_NAME:?SERVICE_NAME not set in ${SITE_CONF}}"
readonly NEXTJS_PORT="${NEXTJS_PORT:?NEXTJS_PORT not set in ${SITE_CONF}}"

readonly STAGING_SITE_NAME="portfolio-staging"
readonly STAGING_DOMAIN="staging.whoisdhruv.com"
readonly STAGING_PORT="3010"
readonly STAGING_BRANCH="deployed/staging"
readonly PRODUCTION_SITE_NAME="portfolio"
readonly PRODUCTION_DOMAIN="whoisdhruv.com"
readonly PRODUCTION_PORT="3000"
readonly PRODUCTION_BRANCH="deployed/production"

# Validate SERVICE_NAME format (used in systemd unit names, nginx configs, paths)
if ! [[ "${SERVICE_NAME}" =~ ^[a-zA-Z0-9_-]+$ ]]; then
    echo "ERROR: SERVICE_NAME must be alphanumeric with dashes/underscores (got: ${SERVICE_NAME})"
    exit 1
fi

# Legacy paths (still referenced for first-run migration + legacy mode)
readonly GIT_ROOT="${GIT_ROOT:?GIT_ROOT not set in ${SITE_CONF}}"
readonly PROJECT_ROOT="${PROJECT_ROOT:?PROJECT_ROOT not set in ${SITE_CONF}}"

# Git
readonly GIT_BRANCH="${GIT_BRANCH:-deployed/production}"
readonly GIT_REMOTE="${GIT_REMOTE:-origin}"

# SSL
readonly SSL_CERT="${SSL_CERT:?SSL_CERT not set in ${SITE_CONF}}"
readonly SSL_KEY="${SSL_KEY:?SSL_KEY not set in ${SITE_CONF}}"

# System user
readonly SERVICE_USER="${MACHINE_USER:-ubuntu}"

# Docker image mode
readonly DOCKER_CONTAINER_NAME="${DOCKER_CONTAINER_NAME:-${SERVICE_NAME}}"
readonly DOCKER_CACHE_UID="${DOCKER_CACHE_UID:-1000}"
readonly DOCKER_CACHE_GID="${DOCKER_CACHE_GID:-1000}"

# Node.js runtime
readonly NODE_HEAP_MB="${NODE_HEAP_MB:-350}"
readonly BUILD_HEAP_MB="${BUILD_HEAP_MB:-512}"

# systemd limits. This 1200/1536 MB profile is a provisional minimum; measure
# peak RSS under production TTS load before treating it as a final sizing.
readonly MEMORY_HIGH_MB="${MEMORY_HIGH_MB:-1200}"
readonly MEMORY_MAX_MB="${MEMORY_MAX_MB:-1536}"
readonly CPU_QUOTA_PERCENT="${CPU_QUOTA_PERCENT:-180}"

# Pocket TTS topology. Site config is authoritative because staging and
# production use separate private gateway ports on the same large VM.
readonly TTS_NODE_MODE="${TTS_NODE_MODE:-local}"
readonly TTS_PRIVATE_LISTEN="${TTS_PRIVATE_LISTEN:-}"
readonly TTS_ALLOWED_CLIENTS="${TTS_ALLOWED_CLIENTS:-}"
readonly TTS_BACKEND_URL="${TTS_BACKEND_URL:-}"
readonly TTS_BACKEND_TOKEN="${TTS_BACKEND_TOKEN:-}"

# Priorities
readonly SERVICE_NICE="${SERVICE_NICE:-5}"
readonly BUILD_NICE="${BUILD_NICE:-15}"
readonly BUILD_IONICE_CLASS="${BUILD_IONICE_CLASS:-3}"

# Nginx
readonly NGINX_CONF_TEMPLATE="${NGINX_CONF_TEMPLATE:-nginx-cloudflare.conf}"
readonly NGINX_SITES_AVAILABLE="${NGINX_SITES_AVAILABLE:-/etc/nginx/sites-available}"
readonly NGINX_SITES_ENABLED="${NGINX_SITES_ENABLED:-/etc/nginx/sites-enabled}"
readonly NGINX_CONF_D="${NGINX_CONF_D:-/etc/nginx/conf.d}"
readonly CLOUDFLARE_TRUSTED_PROXIES_CONF="/etc/nginx/cloudflare-policy/trusted-proxies.conf"
readonly CLOUDFLARE_PEER_MAP_CONF="${NGINX_CONF_D}/cloudflare-peer-map.conf"

# Backups & logs
readonly BACKUP_DIR="${BACKUP_DIR:-/var/backups/${SERVICE_NAME}}"
readonly LOG_DIR="${LOG_DIR:-/var/log/${SERVICE_NAME}-deploy}"
readonly BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-7}"
readonly MAX_LOG_FILES="${MAX_LOG_FILES:-10}"

# Build
readonly NPM_BUILD_TIMEOUT="${NPM_BUILD_TIMEOUT:-600}"

# Health check — 60s is safe for 1 OCPU ARM VMs where Node.js startup can take 15-25s
readonly HEALTH_CHECK_RETRIES="${HEALTH_CHECK_RETRIES:-60}"
readonly LOCAL_TTS_HEALTH_TIMEOUT="${LOCAL_TTS_HEALTH_TIMEOUT:-300}"
readonly MIN_DISK_MB="${MIN_DISK_MB:-500}"

# Number of releases to retain (including the current one).
# 2 is the minimum that allows rollback. 3+ gives more rollback depth at disk cost.
# On 1-GB VMs with ~200MB per release, keep it tight.
readonly RELEASE_RETENTION_COUNT="${RELEASE_RETENTION_COUNT:-2}"

# Required env vars. Keep this safe for staging configs that intentionally set
# REQUIRED_ENV_VARS="" to allow either Groq-first or legacy LLM_* providers.
REQUIRED_ENV_ARRAY=()
if [[ -n "${REQUIRED_ENV_VARS-}" ]]; then
    IFS=',' read -ra REQUIRED_ENV_ARRAY <<< "${REQUIRED_ENV_VARS}"
fi

#===============================================================================
# DERIVED CONSTANTS — ARTIFACT LAYOUT
#===============================================================================

readonly DEPLOY_ROOT="/opt/${SERVICE_NAME}"
readonly DEPLOY_CONFIG_DIR="${DEPLOY_ROOT}/config"
readonly DEPLOY_RELEASES_DIR="${DEPLOY_ROOT}/releases"
readonly DEPLOY_CURRENT_LINK="${DEPLOY_ROOT}/current"
readonly DEPLOY_ENV_FILE="${DEPLOY_CONFIG_DIR}/.env.local"
readonly DEPLOY_LOCK_FILE="/var/lock/${SERVICE_NAME}-deploy.lock"
readonly HOST_OPS_LOCK_FILE="/var/lock/portfolio-host-ops.lock"
readonly TTS_CACHE_DIR="/var/cache/${SERVICE_NAME}/pocket-tts"
readonly LEGACY_TTS_CACHE_DIR="/var/cache/${SERVICE_NAME}/kitten-tts"
readonly DOCKER_BUNDLED_TTS_REFERENCE_PATH="/app/public/sounds/voice/TTSReference.mp3"
readonly ARTIFACT_TTS_REFERENCE_PATH="${DEPLOY_CURRENT_LINK}/public/sounds/voice/TTSReference.mp3"
readonly TTS_VOICE_STATE_PATH="${TTS_CACHE_DIR}/custom-dhruv.safetensors"

# Legacy paths (for first-run migration + backward compat)
readonly LEGACY_STANDALONE_DIR="${PROJECT_ROOT}/.next/standalone"
readonly LEGACY_ENV_FILE="${PROJECT_ROOT}/.env.local"
readonly LEGACY_STANDALONE_ENV_FILE="${LEGACY_STANDALONE_DIR}/.env.local"
readonly LEGACY_TTS_REFERENCE_PATH="${LEGACY_STANDALONE_DIR}/public/sounds/voice/TTSReference.mp3"

# Configs
readonly SYSTEMD_UNIT="/etc/systemd/system/${SERVICE_NAME}.service"
readonly NGINX_ACTIVE_CONF="${NGINX_SITES_AVAILABLE}/${SERVICE_NAME}"
readonly NGINX_ZONES_CONF="${NGINX_CONF_D}/${SERVICE_NAME}-zones.conf"
readonly LOG_FILE="${LOG_DIR}/deploy-$(date +%Y%m%d-%H%M%S).log"

#===============================================================================
# COLOR CODES
#===============================================================================

readonly RED='\033[0;31m'
readonly GREEN='\033[0;32m'
readonly YELLOW='\033[1;33m'
readonly BLUE='\033[0;34m'
readonly MAGENTA='\033[0;35m'
readonly CYAN='\033[0;36m'
readonly WHITE='\033[1;37m'
readonly NC='\033[0m'

#===============================================================================
# MUTABLE STATE
#===============================================================================

MODE="legacy"              # "artifact" | "image" | "legacy"
RELEASE_DIR=""             # set in image/artifact mode
RELEASE_ID=""              # release directory basename in image/artifact/rollback mode
RELEASE_SHA=""             # set in image/artifact mode
NEW_RELEASE_DIR=""         # final release directory materialized by this deploy
DOCKER_IMAGE=""             # set in image mode
DOCKER_HOST_ARCH=""         # normalized Docker daemon architecture in image mode
ROLLBACK_TARGET_SHA=""      # set in rollback mode when a specific target is requested
DOCKER_TTS_REFERENCE_PATH="${DOCKER_BUNDLED_TTS_REFERENCE_PATH}"
DOCKER_TTS_VOICE_STATE_PATH="${TTS_VOICE_STATE_PATH}"
DOCKER_TTS_REFERENCE_HOST_PATH=""

SKIP_GIT=false
SKIP_DEPS=false
SKIP_BUILD=false
SKIP_NGINX=false
FORCE_DEPLOY=false
DEPLOYMENT_START_TIME=""

# Rollback state — captured BEFORE mutations so cleanup() can restore
ROLLBACK_SYSTEMD_BACKUP=""
ROLLBACK_NGINX_BACKUP=""
ROLLBACK_PREV_SHA=""
ROLLBACK_SYSTEMD_ACTIVATED=false
ROLLBACK_SERVICE_STOPPED=false
ROLLBACK_SYMLINK_FLIPPED=false
ROLLBACK_NGINX_ACTIVATED=false
ROLLBACK_PREV_DOCKER_IMAGE=""
EXTRACT_CONTAINER=""
HOST_OPS_LOCK_DEPTH=0

# Staging files (written before atomic activation)
STAGED_SYSTEMD_UNIT=""
STAGED_NGINX_CONF=""

#===============================================================================
# LOGGING
#===============================================================================

acquire_host_ops_lock() {
    if (( HOST_OPS_LOCK_DEPTH == 0 )); then
        exec 8>"${HOST_OPS_LOCK_FILE}" || return 1
        flock -w 120 8 || return 1
    fi
    HOST_OPS_LOCK_DEPTH=$((HOST_OPS_LOCK_DEPTH + 1))
}

release_host_ops_lock() {
    if (( HOST_OPS_LOCK_DEPTH > 0 )); then
        HOST_OPS_LOCK_DEPTH=$((HOST_OPS_LOCK_DEPTH - 1))
        if (( HOST_OPS_LOCK_DEPTH == 0 )); then
            flock -u 8 2>/dev/null || true
            exec 8>&-
        fi
    fi
}

log_file_writable() {
    [[ -n "${LOG_FILE:-}" ]] && {
        [[ -w "${LOG_FILE}" ]] || { [[ ! -e "${LOG_FILE}" ]] && [[ -d "${LOG_DIR}" ]] && [[ -w "${LOG_DIR}" ]]; }
    }
}

log() {
    local level="$1"; shift
    local message="$*"
    local ts
    ts=$(date '+%Y-%m-%d %H:%M:%S')

    if log_file_writable; then
        echo "[${ts}] [${level}] ${message}" >> "${LOG_FILE}"
    fi

    case "${level}" in
        INFO)    echo -e "${CYAN}[${ts}]${NC} ${GREEN}[INFO]${NC} ${message}" ;;
        WARN)    echo -e "${CYAN}[${ts}]${NC} ${YELLOW}[WARN]${NC} ${message}" ;;
        ERROR)   echo -e "${CYAN}[${ts}]${NC} ${RED}[ERROR]${NC} ${message}" ;;
        DEBUG)   echo -e "${CYAN}[${ts}]${NC} ${MAGENTA}[DEBUG]${NC} ${message}" ;;
        STEP)    echo -e "\n${CYAN}[${ts}]${NC} ${BLUE}[STEP]${NC} ${WHITE}${message}${NC}" ;;
        SUCCESS) echo -e "${CYAN}[${ts}]${NC} ${GREEN}[SUCCESS]${NC} ${GREEN}${message}${NC}" ;;
    esac
}

log_separator() {
    local line
    line=$(printf '%*s' 80 '' | tr ' ' "${1:-=}")
    echo -e "${BLUE}${line}${NC}"
    if log_file_writable; then
        echo "${line}" >> "${LOG_FILE}"
    fi
}

#===============================================================================
# ARG PARSING
#===============================================================================

show_help() {
    cat << 'EOF'
Usage:
    Image mode (containerized production path — invoked by deploy.yml):
        sudo bash <kit>/deploy.sh --image <image-ref> --sha <sha> --site <name>

  Artifact mode (production path — invoked by deploy.yml from within the tarball):
    sudo bash <release>/.deploy/deploy.sh --release-dir <release> --sha <sha> --site <name>

  Legacy mode (emergency recovery only — runs full build on VM):
    sudo deployWebsite [--site NAME] [--skip-git|--skip-deps|--skip-build|--skip-nginx|--force]

OPTIONS
  --release-dir DIR   Artifact mode: path to extracted standalone bundle
    --image IMAGE       Image mode: immutable Docker image ref or digest
    --sha SHA           Image/artifact mode: git SHA identifying this build
  --site NAME         Site config in /etc/deploy/sites/ (default: portfolio)
  --skip-git          (legacy) Skip git pull
  --skip-deps         (legacy) Skip npm ci
  --skip-build        (legacy) Skip npm ci + next build
  --skip-nginx        Skip nginx config update & reload
    --rollback          Roll back to the newest previous retained release
    --rollback-to SHA   Roll back to a specific retained release SHA
  --force             (legacy) Deploy even with uncommitted changes
  --help, -h          Show this help

CONFIGURATION
  Machine config: /etc/deploy/machine.conf
  Site config:    /etc/deploy/sites/<name>.conf

LAYOUT (image/artifact mode)
    /opt/<service>/config/.env.local        — secrets, survives deploys
    /opt/<service>/releases/<sha>/          — artifact release, auto-trimmed
    /opt/<service>/releases/<sha>-<digest>/ — image release; digest is 12 hex chars
    /opt/<service>/current -> releases/X    — atomic symlink flipped at deploy time
EOF
    exit 0
}

parse_arguments() {
    while [[ $# -gt 0 ]]; do
        case "$1" in
            --site)
                # Already captured in early parsing; skip value
                shift
                if [[ $# -gt 0 ]] && [[ "$1" != --* ]]; then
                    shift
                fi
                ;;
            --release-dir)
                RELEASE_DIR="${2:-}"
                if [[ -z "${RELEASE_DIR}" ]] || [[ "${RELEASE_DIR}" == --* ]]; then
                    log ERROR "--release-dir requires a path"
                    exit 1
                fi
                shift 2
                ;;
            --sha)
                RELEASE_SHA="${2:-}"
                if [[ -z "${RELEASE_SHA}" ]] || [[ "${RELEASE_SHA}" == --* ]]; then
                    log ERROR "--sha requires a value"
                    exit 1
                fi
                shift 2
                ;;
            --image)
                DOCKER_IMAGE="${2:-}"
                if [[ -z "${DOCKER_IMAGE}" ]] || [[ "${DOCKER_IMAGE}" == --* ]]; then
                    log ERROR "--image requires an image reference"
                    exit 1
                fi
                if ! [[ "${DOCKER_IMAGE}" =~ @sha256:[0-9a-f]{64}$ ]]; then
                    log ERROR "--image must end with an immutable lowercase digest (expected repo@sha256:<64 lowercase hex>, got: ${DOCKER_IMAGE})"
                    exit 1
                fi
                shift 2
                ;;
            --rollback)
                MODE="rollback"
                shift
                ;;
            --rollback-to)
                MODE="rollback"
                ROLLBACK_TARGET_SHA="${2:-}"
                if [[ -z "${ROLLBACK_TARGET_SHA}" ]] || [[ "${ROLLBACK_TARGET_SHA}" == --* ]]; then
                    log ERROR "--rollback-to requires a release SHA"
                    exit 1
                fi
                shift 2
                ;;
            --skip-git)   SKIP_GIT=true;   shift ;;
            --skip-deps)  SKIP_DEPS=true;  shift ;;
            --skip-build) SKIP_BUILD=true; shift ;;
            --skip-nginx) SKIP_NGINX=true; shift ;;
            --force)      FORCE_DEPLOY=true; shift ;;
            --help|-h)    show_help ;;
            *)
                log ERROR "Unknown option: $1  (use --help)"
                exit 1 ;;
        esac
    done

    if [[ -n "${RELEASE_DIR}" ]] && [[ -n "${DOCKER_IMAGE}" ]]; then
        log ERROR "Use either --release-dir or --image, not both"
        exit 1
    fi

    if [[ "${MODE}" == "rollback" ]]; then
        if [[ -n "${RELEASE_DIR}" ]] || [[ -n "${DOCKER_IMAGE}" ]] || [[ -n "${RELEASE_SHA}" ]]; then
            log ERROR "Rollback mode cannot be combined with --release-dir, --image, or --sha"
            exit 1
        fi
        if [[ -n "${ROLLBACK_TARGET_SHA}" ]] && ! [[ "${ROLLBACK_TARGET_SHA}" =~ ^[0-9a-fA-F]{7,40}$ ]]; then
            log ERROR "--rollback-to must be a 7-40 character hexadecimal SHA"
            exit 1
        fi
    # Dispatch: image mode iff --image given; artifact mode iff --release-dir given
    elif [[ -n "${DOCKER_IMAGE}" ]]; then
        MODE="image"
        if [[ -z "${RELEASE_SHA}" ]]; then
            log ERROR "--image requires --sha"
            exit 1
        fi
    elif [[ -n "${RELEASE_DIR}" ]]; then
        MODE="artifact"
        if [[ -z "${RELEASE_SHA}" ]]; then
            log ERROR "--release-dir requires --sha"
            exit 1
        fi
        # Normalize & validate — use an explicit if to avoid pipeline precedence
        # traps under set -e.
        if [[ ! -d "${RELEASE_DIR}" ]]; then
            log ERROR "--release-dir not a valid directory: ${RELEASE_DIR}"
            exit 1
        fi
        local resolved
        if ! resolved=$(cd "${RELEASE_DIR}" && pwd); then
            log ERROR "Could not resolve --release-dir: ${RELEASE_DIR}"
            exit 1
        fi
        RELEASE_DIR="${resolved}"
    fi
}

#===============================================================================
# CLEANUP / ROLLBACK
#===============================================================================

cleanup() {
    local exit_code=$?
    trap - EXIT
    set +e

    if [[ -n "${EXTRACT_CONTAINER}" ]]; then
        docker rm -f "${EXTRACT_CONTAINER}" >/dev/null 2>&1 || true
        EXTRACT_CONTAINER=""
    fi

    if [[ ${exit_code} -ne 0 ]]; then
        log_separator
        log ERROR "Deployment failed (exit ${exit_code}). Log: ${LOG_FILE}"

        if [[ "${MODE}" == "artifact" ]] || [[ "${MODE}" == "image" ]] || [[ "${MODE}" == "rollback" ]]; then
            rollback_artifact
        else
            rollback_legacy_nginx
        fi
    fi

    if [[ -n "${DEPLOYMENT_START_TIME}" ]]; then
        local dur=$(( $(date +%s) - DEPLOYMENT_START_TIME ))
        log INFO "Total time: $((dur / 60))m $((dur % 60))s"
    fi

    while (( HOST_OPS_LOCK_DEPTH > 0 )); do
        release_host_ops_lock
    done

    exit "${exit_code}"
}

# Artifact-mode rollback: undo mutations in reverse order
rollback_artifact() {
    log WARN "Rolling back artifact deploy..."

    # 1. Flip symlink back to previous release (if we flipped it)
    if [[ "${ROLLBACK_SYMLINK_FLIPPED}" == "true" ]] && [[ -n "${ROLLBACK_PREV_SHA}" ]]; then
        local prev_target="${DEPLOY_RELEASES_DIR}/${ROLLBACK_PREV_SHA}"
        if [[ -d "${prev_target}" ]]; then
            log INFO "Restoring symlink: current -> ${ROLLBACK_PREV_SHA}"
            ln -sfn "${prev_target}" "${DEPLOY_CURRENT_LINK}.tmp" && \
                mv -Tf "${DEPLOY_CURRENT_LINK}.tmp" "${DEPLOY_CURRENT_LINK}" && \
                log SUCCESS "Symlink restored" || \
                log ERROR "CRITICAL: Failed to restore symlink — manual intervention required"
        else
            log ERROR "CRITICAL: Previous release ${ROLLBACK_PREV_SHA} not found for rollback"
        fi
    fi

    # 2. Restore systemd unit (if we activated a new one)
    if [[ "${ROLLBACK_SYSTEMD_ACTIVATED}" == "true" ]] && [[ -n "${ROLLBACK_SYSTEMD_BACKUP}" ]] && [[ -f "${ROLLBACK_SYSTEMD_BACKUP}" ]]; then
        log INFO "Restoring systemd unit from ${ROLLBACK_SYSTEMD_BACKUP}"
        if cp "${ROLLBACK_SYSTEMD_BACKUP}" "${SYSTEMD_UNIT}"; then
            systemctl daemon-reload
            systemctl restart "${SERVICE_NAME}" 2>/dev/null || \
                log ERROR "CRITICAL: Service restart after systemd rollback failed"
        else
            log ERROR "CRITICAL: Could not restore systemd unit"
        fi
    elif [[ "${ROLLBACK_SYSTEMD_ACTIVATED}" == "true" ]]; then
        # We activated a new unit but had no prior one to back up. Remove the
        # (probably broken) new unit so we don't leave systemd in a weird state.
        log WARN "No systemd backup to restore — removing newly-activated unit"
        systemctl stop "${SERVICE_NAME}" 2>/dev/null || true
        systemctl disable "${SERVICE_NAME}" 2>/dev/null || true
        rm -f "${SYSTEMD_UNIT}"
        systemctl daemon-reload
    elif [[ "${ROLLBACK_SERVICE_STOPPED}" == "true" ]]; then
        log INFO "Restarting previously stopped service ${SERVICE_NAME}..."
        systemctl start "${SERVICE_NAME}" 2>/dev/null || \
            log ERROR "CRITICAL: Service restart after pre-activation failure failed"
    fi

    # 3. Restore nginx config (if we activated a new one) and reload
    if [[ "${ROLLBACK_NGINX_ACTIVATED}" == "true" ]] && [[ -n "${ROLLBACK_NGINX_BACKUP}" ]] && [[ -f "${ROLLBACK_NGINX_BACKUP}" ]]; then
        log INFO "Restoring nginx config from ${ROLLBACK_NGINX_BACKUP}"
        if acquire_host_ops_lock; then
            if cp "${ROLLBACK_NGINX_BACKUP}" "${NGINX_ACTIVE_CONF}" && nginx -t &>/dev/null && systemctl reload nginx; then
                clear_nginx_proxy_cache
                log SUCCESS "nginx rolled back"
            else
                log ERROR "CRITICAL: nginx rollback failed — manual intervention required"
            fi
            release_host_ops_lock
        else
            log ERROR "CRITICAL: Could not acquire host lock for nginx rollback"
        fi
    fi

    # Remove only a final release directory created by this failed deploy, and
    # only after restoration confirms it is no longer active.
    if [[ -n "${NEW_RELEASE_DIR}" ]] && [[ -d "${NEW_RELEASE_DIR}" ]]; then
        local current_target=""
        local new_release_target=""
        current_target=$(readlink -f "${DEPLOY_CURRENT_LINK}" 2>/dev/null || true)
        new_release_target=$(readlink -f "${NEW_RELEASE_DIR}" 2>/dev/null || true)
        if [[ -n "${new_release_target}" ]] && [[ "${current_target}" != "${new_release_target}" ]]; then
            log INFO "Removing failed staged release: ${NEW_RELEASE_DIR}"
            rm -rf "${NEW_RELEASE_DIR}"
        else
            log WARN "Keeping failed staged release because it is still active: ${NEW_RELEASE_DIR}"
        fi
    fi

    log WARN "Rollback complete. Previous release should be serving traffic."
}

rollback_legacy_nginx() {
    if [[ -n "${ROLLBACK_NGINX_BACKUP}" ]] && [[ -f "${ROLLBACK_NGINX_BACKUP}" ]]; then
        log WARN "Rolling back nginx configuration..."
        if acquire_host_ops_lock; then
            if cp "${ROLLBACK_NGINX_BACKUP}" "${NGINX_ACTIVE_CONF}" && nginx -t &>/dev/null && systemctl reload nginx; then
                clear_nginx_proxy_cache
                log SUCCESS "nginx rolled back"
            else
                log ERROR "CRITICAL: nginx rollback failed — manual intervention required"
            fi
            release_host_ops_lock
        else
            log ERROR "CRITICAL: Could not acquire host lock for nginx rollback"
        fi
    fi
}

#===============================================================================
# PRE-FLIGHT (shared between modes)
#===============================================================================

check_root() {
    log STEP "Checking root privileges..."
    if [[ $EUID -ne 0 ]]; then
        log ERROR "This script must be run as root (sudo)"
        exit 1
    fi
    log SUCCESS "Running as root"
}

check_dependencies() {
    log STEP "Checking dependencies..."
    local deps=("nginx" "systemctl" "curl" "sed" "awk" "flock")
    if [[ "${MODE}" == "legacy" ]]; then
        deps+=("git" "node" "npm" "nice" "ionice")
    elif [[ "${MODE}" == "image" ]]; then
        deps+=("docker")
    fi

    local missing=()
    for cmd in "${deps[@]}"; do
        if ! command -v "${cmd}" &>/dev/null; then
            missing+=("${cmd}")
        fi
    done

    if [[ ${#missing[@]} -gt 0 ]]; then
        log ERROR "Missing: ${missing[*]}"
        exit 1
    fi
    if [[ "${MODE}" == "image" ]] && ! docker info &>/dev/null; then
        log ERROR "Docker is installed but the daemon is not reachable"
        exit 1
    fi
    if [[ "${MODE}" == "image" ]]; then
        detect_docker_host_architecture
    fi
    log SUCCESS "All dependencies present"
}

check_cloudflare_origin_policy() {
    log STEP "Checking Cloudflare origin policy..."
    if [[ ! -s "${CLOUDFLARE_TRUSTED_PROXIES_CONF}" ]] || [[ ! -s "${CLOUDFLARE_PEER_MAP_CONF}" ]]; then
        log ERROR "Cloudflare origin policy is missing. Run /usr/local/sbin/update-cloudflare-origin-policy before deploying."
        exit 1
    fi
    if ! grep -Fq 'geo $realip_remote_addr $cloudflare_peer_allowed' "${CLOUDFLARE_PEER_MAP_CONF}"; then
        log ERROR "Cloudflare peer map is malformed: ${CLOUDFLARE_PEER_MAP_CONF}"
        exit 1
    fi
    log SUCCESS "Cloudflare origin policy present"
}

detect_docker_host_architecture() {
    local docker_arch
    docker_arch=$(docker info --format '{{.Architecture}}' 2>/dev/null || true)

    case "${docker_arch}" in
        x86_64|amd64)
            DOCKER_HOST_ARCH="amd64"
            ;;
        aarch64|arm64)
            DOCKER_HOST_ARCH="arm64"
            ;;
        *)
            log ERROR "Unsupported Docker host architecture: ${docker_arch:-unknown} (supported: x86_64/amd64, aarch64/arm64)"
            exit 1
            ;;
    esac

    log INFO "Docker host architecture: ${DOCKER_HOST_ARCH}"
}

verify_pulled_image_architecture() {
    if [[ -z "${DOCKER_HOST_ARCH}" ]]; then
        log ERROR "Docker host architecture was not detected before image validation"
        exit 1
    fi

    local image_arch
    image_arch=$(docker image inspect --format '{{.Architecture}}' "${DOCKER_IMAGE}" 2>/dev/null || true)
    if [[ "${image_arch}" != "${DOCKER_HOST_ARCH}" ]]; then
        log ERROR "Pulled image architecture mismatch: expected ${DOCKER_HOST_ARCH}, got ${image_arch:-unknown}"
        exit 1
    fi

    log SUCCESS "Pulled image architecture verified: ${image_arch}"
}

validate_runtime_profile() {
    validate_tts_topology
    validate_local_tts_physical_memory

    if [[ "${SKIP_NGINX}" == "true" ]] && [[ "${TTS_NODE_MODE}" == "remote" ]]; then
        echo "ERROR: --skip-nginx is unsafe for remote TTS nodes because the public proxy topology must be activated." >&2
        exit 1
    fi

    if [[ "${MODE}" == "artifact" ]] && [[ "${TTS_NODE_MODE}" == "local" ]]; then
        echo "ERROR: Artifact mode cannot serve required Pocket TTS because its Python dependencies are not bundled. Deploy with --image instead." >&2
        exit 1
    fi

    if [[ "${MODE}" == "image" ]]; then
        validate_image_memory_profile
    fi
}

validate_local_tts_physical_memory() {
    [[ "${TTS_NODE_MODE}" == "local" ]] || return 0

    local physical_memory_mb
    physical_memory_mb=$(awk '/^MemTotal:/ { print int($2 / 1024) }' /proc/meminfo)
    if ! [[ "${physical_memory_mb}" =~ ^[0-9]+$ ]] || (( physical_memory_mb < 1900 )); then
        echo "ERROR: Local Pocket TTS requires at least 1900 MB physical RAM; detected ${physical_memory_mb:-unknown} MB." >&2
        exit 1
    fi
}

validate_image_memory_profile() {
    if ! [[ "${MEMORY_MAX_MB}" =~ ^[0-9]+$ ]] || ! [[ "${MEMORY_HIGH_MB}" =~ ^[0-9]+$ ]] \
        || (( MEMORY_MAX_MB <= 0 )) || (( MEMORY_HIGH_MB <= 0 )) || (( MEMORY_HIGH_MB > MEMORY_MAX_MB )); then
        echo "ERROR: Image mode requires positive numeric memory limits with MEMORY_HIGH_MB<=MEMORY_MAX_MB." >&2
        exit 1
    fi
    if [[ "${TTS_NODE_MODE}" == "local" ]] \
        && (( MEMORY_MAX_MB < 1536 || MEMORY_HIGH_MB < 1200 )); then
        echo "ERROR: Image mode requires MEMORY_MAX_MB>=1536 and MEMORY_HIGH_MB>=1200. Update /etc/deploy/machine.conf before deploying." >&2
        exit 1
    fi
}

is_private_ipv4() {
    local ip="$1"
    local first second third fourth
    IFS=. read -r first second third fourth <<< "${ip}"
    [[ -n "${first}" && -n "${second}" && -n "${third}" && -n "${fourth}" ]] || return 1
    [[ "${first}" =~ ^[0-9]+$ && "${second}" =~ ^[0-9]+$ && "${third}" =~ ^[0-9]+$ && "${fourth}" =~ ^[0-9]+$ ]] || return 1
    local octet
    for octet in "${first}" "${second}" "${third}" "${fourth}"; do
        [[ "${octet}" == "0" || "${octet}" != 0* ]] || return 1
    done
    first=$((10#${first}))
    second=$((10#${second}))
    third=$((10#${third}))
    fourth=$((10#${fourth}))
    (( first <= 255 && second <= 255 && third <= 255 && fourth <= 255 )) || return 1
    (( first == 10 )) || (( first == 172 && second >= 16 && second <= 31 )) || (( first == 192 && second == 168 ))
}

validate_tts_port() {
    local port="$1"
    [[ "${port}" =~ ^[0-9]{1,5}$ ]] && [[ "${port}" != 0* ]] && (( port >= 1 && port <= 65535 ))
}

validate_tts_topology() {
    case "${TTS_NODE_MODE}" in
        local|remote) ;;
        *)
            echo "ERROR: TTS_NODE_MODE must be exactly local or remote (got: ${TTS_NODE_MODE})" >&2
            exit 1
            ;;
    esac

    if ! [[ "${TTS_BACKEND_TOKEN}" =~ ^[A-Za-z0-9_-]{32,128}$ ]]; then
        echo "ERROR: TTS_BACKEND_TOKEN must be 32-128 characters using only letters, digits, underscore, or dash." >&2
        exit 1
    fi

    if [[ "${TTS_NODE_MODE}" == "remote" ]]; then
        local remote_ip remote_port
        if ! [[ "${TTS_BACKEND_URL}" =~ ^http://([0-9]{1,3}(\.[0-9]{1,3}){3}):([0-9]{1,5})$ ]]; then
            echo "ERROR: TTS_BACKEND_URL must be exactly http://<private-ipv4>:<port> with no path, query, userinfo, or TLS." >&2
            exit 1
        fi
        remote_ip="${BASH_REMATCH[1]}"
        remote_port="${BASH_REMATCH[3]}"
        is_private_ipv4 "${remote_ip}" || { echo "ERROR: TTS_BACKEND_URL must use an RFC1918 private IPv4 address." >&2; exit 1; }
        validate_tts_port "${remote_port}" || { echo "ERROR: TTS_BACKEND_URL port is invalid." >&2; exit 1; }
        return 0
    fi

    local listen_ip listen_port client client_ip prefix
    if ! [[ "${TTS_PRIVATE_LISTEN}" =~ ^([0-9]{1,3}(\.[0-9]{1,3}){3}):([0-9]{1,5})$ ]]; then
        echo "ERROR: TTS_PRIVATE_LISTEN must be <private-ipv4>:<port>." >&2
        exit 1
    fi
    listen_ip="${BASH_REMATCH[1]}"
    listen_port="${BASH_REMATCH[3]}"
    is_private_ipv4 "${listen_ip}" || { echo "ERROR: TTS_PRIVATE_LISTEN must use an RFC1918 private interface address." >&2; exit 1; }
    validate_tts_port "${listen_port}" || { echo "ERROR: TTS_PRIVATE_LISTEN port is invalid." >&2; exit 1; }

    [[ -n "${TTS_ALLOWED_CLIENTS}" ]] || { echo "ERROR: TTS_ALLOWED_CLIENTS must contain at least one private IPv4 address or CIDR." >&2; exit 1; }
    IFS=',' read -ra tts_clients <<< "${TTS_ALLOWED_CLIENTS}"
    for client in "${tts_clients[@]}"; do
        prefix=""
        if [[ "${client}" == */* ]]; then
            client_ip="${client%/*}"
            prefix="${client##*/}"
            [[ "${prefix}" =~ ^([89]|[12][0-9]|3[0-2])$ ]] \
                || { echo "ERROR: Invalid TTS_ALLOWED_CLIENTS CIDR prefix." >&2; exit 1; }
        else
            client_ip="${client}"
        fi
        is_private_ipv4 "${client_ip}" \
            || { echo "ERROR: TTS_ALLOWED_CLIENTS entries must be RFC1918 IPv4 addresses or CIDRs." >&2; exit 1; }
        if [[ -n "${prefix}" ]]; then
            local client_first client_second
            IFS=. read -r client_first client_second _ <<< "${client_ip}"
            client_first=$((10#${client_first}))
            client_second=$((10#${client_second}))
            if (( client_first == 172 && prefix < 12 )) || (( client_first == 192 && client_second == 168 && prefix < 16 )); then
                echo "ERROR: TTS_ALLOWED_CLIENTS CIDR cannot extend outside its RFC1918 range." >&2
                exit 1
            fi
        fi
    done
}

check_disk_space() {
    log STEP "Checking disk space..."
    local avail
    avail=$(df -m / | awk 'NR==2{print $4}')
    if [[ ${avail} -lt ${MIN_DISK_MB} ]]; then
        log ERROR "Only ${avail}MB free (need ${MIN_DISK_MB}MB)"
        exit 1
    fi

    # Artifact-mode extra check: release is ~2× staged size; bail early if tight
    if [[ "${MODE}" == "artifact" ]] && [[ -d "${RELEASE_DIR}" ]]; then
        local release_mb
        release_mb=$(du -sm "${RELEASE_DIR}" 2>/dev/null | awk '{print $1}')
        local need_mb=$(( release_mb * 2 + 100 ))   # 2× plus 100MB safety
        if [[ ${avail} -lt ${need_mb} ]]; then
            log ERROR "Disk tight: ${avail}MB free, need ~${need_mb}MB (2× release + safety)"
            exit 1
        fi
        log DEBUG "Disk: ${avail}MB free, release: ${release_mb}MB, needed: ${need_mb}MB"
    fi

    log SUCCESS "Disk OK: ${avail}MB free"
}

check_ssl_certs() {
    log STEP "Validating SSL certificates..."
    [[ -f "${SSL_CERT}" ]] || { log ERROR "SSL cert missing: ${SSL_CERT}"; exit 1; }
    [[ -f "${SSL_KEY}" ]]  || { log ERROR "SSL key missing: ${SSL_KEY}"; exit 1; }

    local perms
    perms=$(stat -c "%a" "${SSL_KEY}")
    if [[ "${perms}" != "600" ]]; then
        log WARN "Fixing SSL key permissions (${perms} → 600)"
        chmod 600 "${SSL_KEY}"
    fi
    log SUCCESS "SSL OK"
}

is_staging_site() {
    [[ "${SITE_NAME}" == "${STAGING_SITE_NAME}" ]] \
        || [[ "${SERVICE_NAME}" == "${STAGING_SITE_NAME}" ]] \
        || [[ "${DOMAIN}" == "${STAGING_DOMAIN}" ]]
}

is_production_site() {
    [[ "${SITE_NAME}" == "${PRODUCTION_SITE_NAME}" ]] \
        || [[ "${SERVICE_NAME}" == "${PRODUCTION_SITE_NAME}" ]] \
        || [[ "${DOMAIN}" == "${PRODUCTION_DOMAIN}" ]]
}

validate_production_port_owner() {
    if ! is_production_site || is_staging_site; then
        return 0
    fi

    log STEP "Validating production port ownership..."

    if ! command -v ss &>/dev/null; then
        log ERROR "Cannot validate production port ownership because ss is not installed"
        exit 1
    fi

    local pids
    pids=$(ss -tlnp "sport = :${NEXTJS_PORT}" 2>/dev/null \
        | grep -oP 'pid=\K[0-9]+' | sort -u || true)

    if [[ -z "${pids}" ]]; then
        log SUCCESS "Port ${NEXTJS_PORT} is free"
        return 0
    fi

    local main_pid=""
    if systemctl is-active --quiet "${SERVICE_NAME}" 2>/dev/null; then
        main_pid=$(systemctl show -p MainPID --value "${SERVICE_NAME}" 2>/dev/null || true)
    fi

    local docker_pid=""
    local docker_container_id=""
    local docker_port_output=""
    local docker_port_matches=false
    if command -v docker &>/dev/null; then
        docker_pid=$(docker inspect --format '{{.State.Pid}}' "${DOCKER_CONTAINER_NAME}" 2>/dev/null || true)
        docker_container_id=$(docker inspect --format '{{.Id}}' "${DOCKER_CONTAINER_NAME}" 2>/dev/null || true)
        docker_port_output=$(docker port "${DOCKER_CONTAINER_NAME}" "${NEXTJS_PORT}/tcp" 2>/dev/null || true)
        if echo "${docker_port_output}" | grep -qE "(^|:)${NEXTJS_PORT}$"; then
            docker_port_matches=true
        fi
    fi
    local docker_container_id_short="${docker_container_id:0:12}"

    local pid
    for pid in ${pids}; do
        if [[ -n "${main_pid}" ]] && [[ "${main_pid}" != "0" ]] && [[ "${pid}" == "${main_pid}" ]]; then
            continue
        fi
        if [[ -n "${docker_pid}" ]] && [[ "${docker_pid}" != "0" ]] && [[ "${pid}" == "${docker_pid}" ]]; then
            continue
        fi

        local cgroup=""
        cgroup=$(cat "/proc/${pid}/cgroup" 2>/dev/null || true)
        if echo "${cgroup}" | grep -qE "/system.slice/${SERVICE_NAME}\.service"; then
            continue
        fi
        if [[ -n "${docker_container_id}" ]] && echo "${cgroup}" | grep -qE "(${docker_container_id}|${docker_container_id_short})"; then
            continue
        fi

        local command=""
        command=$(ps -p "${pid}" -o comm= 2>/dev/null || true)
        if [[ "${docker_port_matches}" == "true" ]] && [[ "${command}" == "docker-proxy" ]]; then
            continue
        fi

        log ERROR "Port ${NEXTJS_PORT} is owned by unknown PID ${pid} (${command:-unknown}), not ${SERVICE_NAME}.service or ${DOCKER_CONTAINER_NAME}."
        log ERROR "Stop or migrate the unknown listener before deploying. Refusing to kill it automatically."
        exit 1
    done

    log SUCCESS "Port ${NEXTJS_PORT} listener belongs to ${SERVICE_NAME}"
}

validate_site_contract() {
    log STEP "Validating site deployment contract..."

    if ! is_staging_site && ! is_production_site; then
        log SUCCESS "Site contract OK: ${SITE_NAME} (${DOMAIN}) on :${NEXTJS_PORT}"
        return 0
    fi

    if is_production_site && ! is_staging_site; then
        local failures=()
        [[ "${SITE_NAME}" == "${PRODUCTION_SITE_NAME}" ]] \
            || failures+=("--site must be ${PRODUCTION_SITE_NAME} (got ${SITE_NAME})")
        [[ "${SERVICE_NAME}" == "${PRODUCTION_SITE_NAME}" ]] \
            || failures+=("SERVICE_NAME must be ${PRODUCTION_SITE_NAME} (got ${SERVICE_NAME})")
        [[ "${DOCKER_CONTAINER_NAME}" == "${PRODUCTION_SITE_NAME}" ]] \
            || failures+=("DOCKER_CONTAINER_NAME must be ${PRODUCTION_SITE_NAME} (got ${DOCKER_CONTAINER_NAME})")
        [[ "${DOMAIN}" == "${PRODUCTION_DOMAIN}" ]] \
            || failures+=("DOMAIN must be ${PRODUCTION_DOMAIN} (got ${DOMAIN})")
        [[ "${NEXTJS_PORT}" == "${PRODUCTION_PORT}" ]] \
            || failures+=("NEXTJS_PORT must be ${PRODUCTION_PORT} (got ${NEXTJS_PORT})")
        [[ "${GIT_BRANCH}" == "${PRODUCTION_BRANCH}" ]] \
            || failures+=("GIT_BRANCH must be ${PRODUCTION_BRANCH} (got ${GIT_BRANCH})")

        if [[ ${#failures[@]} -gt 0 ]]; then
            log ERROR "Refusing production deploy because the site config is not the production contract:"
            local failure
            for failure in "${failures[@]}"; do
                log ERROR "  - ${failure}"
            done
            exit 1
        fi

        validate_production_port_owner
        log SUCCESS "Production contract OK: ${SERVICE_NAME} (${DOMAIN}) on :${NEXTJS_PORT}"
        return 0
    fi

    local failures=()
    [[ "${SITE_NAME}" == "${STAGING_SITE_NAME}" ]] \
        || failures+=("--site must be ${STAGING_SITE_NAME} (got ${SITE_NAME})")
    [[ "${SERVICE_NAME}" == "${STAGING_SITE_NAME}" ]] \
        || failures+=("SERVICE_NAME must be ${STAGING_SITE_NAME} (got ${SERVICE_NAME})")
    [[ "${DOCKER_CONTAINER_NAME}" == "${STAGING_SITE_NAME}" ]] \
        || failures+=("DOCKER_CONTAINER_NAME must be ${STAGING_SITE_NAME} (got ${DOCKER_CONTAINER_NAME})")
    [[ "${DOMAIN}" == "${STAGING_DOMAIN}" ]] \
        || failures+=("DOMAIN must be ${STAGING_DOMAIN} (got ${DOMAIN})")
    [[ "${NEXTJS_PORT}" == "${STAGING_PORT}" ]] \
        || failures+=("NEXTJS_PORT must be ${STAGING_PORT} (got ${NEXTJS_PORT})")
    [[ "${GIT_BRANCH}" == "${STAGING_BRANCH}" ]] \
        || failures+=("GIT_BRANCH must be ${STAGING_BRANCH} (got ${GIT_BRANCH})")

    if [[ ${#failures[@]} -gt 0 ]]; then
        log ERROR "Refusing staging deploy because the site config is not isolated:"
        local failure
        for failure in "${failures[@]}"; do
            log ERROR "  - ${failure}"
        done
        exit 1
    fi

    log SUCCESS "Staging contract OK: ${SERVICE_NAME} (${DOMAIN}) on :${NEXTJS_PORT}"
}

setup_directories() {
    mkdir -p "${LOG_DIR}" "${BACKUP_DIR}"
    # Logs and config backups can echo host configuration; readers use sudo.
    chmod 750 "${LOG_DIR}" "${BACKUP_DIR}"
    touch "${LOG_FILE}"
    chmod 640 "${LOG_FILE}"
}

cleanup_old_artifacts() {
    log STEP "Pruning old logs & backups..."
    local count
    count=$(find "${LOG_DIR}" -name "deploy-*.log" -type f 2>/dev/null | wc -l)
    if [[ ${count} -gt ${MAX_LOG_FILES} ]]; then
        local to_delete=$(( count - MAX_LOG_FILES ))
        find "${LOG_DIR}" -name "deploy-*.log" -type f -printf '%T+ %p\n' \
            | sort | head -n "${to_delete}" \
            | cut -d' ' -f2- | xargs rm -f
    fi
    find "${BACKUP_DIR}" -name "*.backup.*" -type f -mtime "+${BACKUP_RETENTION_DAYS}" -delete 2>/dev/null || true
    if command -v journalctl &>/dev/null; then
        journalctl --vacuum-size=50M -u "${SERVICE_NAME}" &>/dev/null || true
    fi
    log SUCCESS "Cleanup complete"
}

#===============================================================================
# PROCESS CLEANUP (shared — runs on port regardless of mode)
#===============================================================================

kill_orphaned_processes() {
    log STEP "Killing orphaned processes on port ${NEXTJS_PORT}..."

    # PM2 cleanup (legacy deployments may have this)
    if command -v pm2 &>/dev/null; then
        local pm2_list
        pm2_list=$(sudo -u "${SERVICE_USER}" pm2 jlist 2>/dev/null || echo "[]")
        if echo "${pm2_list}" | grep -q '"name":"'"${SERVICE_NAME}"'"'; then
            log WARN "Stopping PM2-managed '${SERVICE_NAME}'..."
            sudo -u "${SERVICE_USER}" pm2 stop "${SERVICE_NAME}" 2>/dev/null || true
            sudo -u "${SERVICE_USER}" pm2 delete "${SERVICE_NAME}" 2>/dev/null || true
            sudo -u "${SERVICE_USER}" pm2 save --force 2>/dev/null || true
        fi
    fi

    # Kill leftover processes on the port (systemd stop handled elsewhere)
    local pids
    pids=$(ss -tlnp "sport = :${NEXTJS_PORT}" 2>/dev/null \
        | grep -oP 'pid=\K[0-9]+' | sort -u || true)

    if [[ -n "${pids}" ]]; then
        log WARN "Found orphaned PIDs on port ${NEXTJS_PORT}: ${pids}"
        for pid in ${pids}; do
            kill "${pid}" 2>/dev/null || true
        done
        sleep 2

        pids=$(ss -tlnp "sport = :${NEXTJS_PORT}" 2>/dev/null \
            | grep -oP 'pid=\K[0-9]+' | sort -u || true)
        if [[ -n "${pids}" ]]; then
            log WARN "Force-killing: ${pids}"
            for pid in ${pids}; do
                kill -9 "${pid}" 2>/dev/null || true
            done
            sleep 1
        fi
    fi

    local remaining_pids
    remaining_pids=$(ss -tlnp "sport = :${NEXTJS_PORT}" 2>/dev/null \
        | grep -oP 'pid=\K[0-9]+' | sort -u || true)
    if [[ -n "${remaining_pids}" ]]; then
        log ERROR "Port ${NEXTJS_PORT} still occupied by PIDs: ${remaining_pids}"
        exit 1
    fi

    log SUCCESS "Port ${NEXTJS_PORT} is clear"
}

#===============================================================================
# ARTIFACT MODE — first-run bootstrap + release management
#===============================================================================

first_run_bootstrap() {
    log STEP "Ensuring /opt/${SERVICE_NAME} layout..."

    # First-run: do the expensive recursive chown + create skeleton.
    # Steady-state: just ensure the dirs exist (cheap stat, no ownership sweep).
    local first_run=false
    if [[ ! -d "${DEPLOY_RELEASES_DIR}" ]]; then
        first_run=true
    fi

    mkdir -p "${DEPLOY_CONFIG_DIR}" "${DEPLOY_RELEASES_DIR}"
    chmod 755 "${DEPLOY_ROOT}" "${DEPLOY_RELEASES_DIR}"
    chmod 750 "${DEPLOY_CONFIG_DIR}"

    if [[ "${first_run}" == "true" ]]; then
        chown -R "${SERVICE_USER}:${SERVICE_USER}" "${DEPLOY_ROOT}"
    else
        # Ensure top-level dirs have correct owner without sweeping releases
        chown "${SERVICE_USER}:${SERVICE_USER}" "${DEPLOY_ROOT}" \
            "${DEPLOY_CONFIG_DIR}" "${DEPLOY_RELEASES_DIR}" 2>/dev/null || true
    fi

    # Migrate .env.local from legacy location if we don't have one yet
    if [[ ! -f "${DEPLOY_ENV_FILE}" ]]; then
        if is_staging_site; then
            log ERROR "No staging .env.local found at ${DEPLOY_ENV_FILE}"
            log ERROR "Create an explicit staging env file; refusing to migrate any legacy/production env into staging."
            exit 1
        fi

        local src=""
        if [[ -f "${LEGACY_ENV_FILE}" ]]; then
            src="${LEGACY_ENV_FILE}"
        elif [[ -f "${LEGACY_STANDALONE_ENV_FILE}" ]]; then
            src="${LEGACY_STANDALONE_ENV_FILE}"
        fi

        if [[ -n "${src}" ]]; then
            log INFO "First-run: migrating .env.local from ${src}"
            cp "${src}" "${DEPLOY_ENV_FILE}"
            chown "${SERVICE_USER}:${SERVICE_USER}" "${DEPLOY_ENV_FILE}"
            chmod 600 "${DEPLOY_ENV_FILE}"
        else
            log ERROR "No .env.local found (tried ${LEGACY_ENV_FILE} and ${LEGACY_STANDALONE_ENV_FILE})"
            log ERROR "Required vars: ${REQUIRED_ENV_ARRAY[*]}"
            exit 1
        fi
    fi

    log SUCCESS "Layout ready: ${DEPLOY_ROOT}"
}

ensure_tts_cache_dir() {
    local new_cache_empty=false
    if [[ ! -d "${TTS_CACHE_DIR}" ]] || [[ -z "$(find "${TTS_CACHE_DIR}" -mindepth 1 -print -quit 2>/dev/null)" ]]; then
        new_cache_empty=true
    fi

    mkdir -p "${TTS_CACHE_DIR}"
    if [[ "${new_cache_empty}" == "true" ]] && [[ -d "${LEGACY_TTS_CACHE_DIR}" ]] \
        && [[ -n "$(find "${LEGACY_TTS_CACHE_DIR}" -mindepth 1 -print -quit 2>/dev/null)" ]]; then
        log INFO "Legacy Kitten TTS cache retained at ${LEGACY_TTS_CACHE_DIR}; Pocket TTS cache starts separately at ${TTS_CACHE_DIR} for rollback/manual cleanup."
    elif [[ -d "${LEGACY_TTS_CACHE_DIR}" ]] && [[ "${new_cache_empty}" != "true" ]]; then
        log INFO "Leaving legacy TTS cache untouched because ${TTS_CACHE_DIR} is populated"
    fi
}

validate_env_file() {
    log STEP "Validating ${DEPLOY_ENV_FILE}..."

    if [[ ! -f "${DEPLOY_ENV_FILE}" ]]; then
        log ERROR ".env.local not found at ${DEPLOY_ENV_FILE}"
        exit 1
    fi

    # Check required vars are present. Use fgrep-style fixed match for the
    # variable name, but pre-filter to non-comment lines and anchor with `cut`
    # so `# FOO=old` in a comment doesn't falsely satisfy FOO.
    local missing=()
    local non_comment
    local required_count=0
    non_comment=$(grep -vE '^[[:space:]]*(#|$)' "${DEPLOY_ENV_FILE}" || true)
    for var in "${REQUIRED_ENV_ARRAY[@]}"; do
        var="$(echo "${var}" | xargs)"
        [[ -z "${var}" ]] && continue
        required_count=$((required_count + 1))
        if ! echo "${non_comment}" | cut -d= -f1 | grep -qxF "${var}"; then
            missing+=("${var}")
        fi
    done
    if [[ ${#missing[@]} -gt 0 ]]; then
        log ERROR "Missing in .env.local: ${missing[*]}"
        exit 1
    fi

    # Validate systemd-compatible syntax — no `export`, no shell interpolation,
    # no multi-line values, no unquoted spaces. systemd silently drops malformed
    # lines which would surface as "missing API key" at runtime — fail loudly here.
    # Accept lower-case keys too (http_proxy, etc. are valid systemd env vars).
    # Report line numbers and key names only: a malformed line may still hold a secret value.
    local bad_lines
    bad_lines=$(grep -nvE '^[[:space:]]*(#|$)' "${DEPLOY_ENV_FILE}" | grep -vE '^[0-9]+:[A-Za-z_][A-Za-z0-9_]*=.*$' || true)
    if [[ -n "${bad_lines}" ]]; then
        log ERROR ".env.local has lines incompatible with systemd EnvironmentFile syntax:"
        echo "${bad_lines}" | head -5 | while IFS= read -r line; do
            local line_no="${line%%:*}"
            local key
            key="$(printf '%s' "${line#*:}" | sed -E 's/^[[:space:]]*(export[[:space:]]+)?([A-Za-z_][A-Za-z0-9_]*)[[:space:]]*=.*/\2/;t;s/.*/<no KEY=>/')"
            log ERROR "  > line ${line_no}: ${key}"
        done
        log ERROR "Each line must be KEY=value (no 'export', no shell \$interpolation, no multi-line)"
        exit 1
    fi

    if [[ "${MODE}" == "image" ]]; then
        local quoted_lines
        quoted_lines=$(grep -nvE '^[[:space:]]*(#|$)' "${DEPLOY_ENV_FILE}" | grep -E "^[0-9]+:[^=]+=[[:space:]]*[\"']" || true)
        if [[ -n "${quoted_lines}" ]]; then
            log ERROR ".env.local has quoted values: Docker --env-file passes surrounding quotes literally. Remove surrounding quotes from these keys:"
            local shown=0
            while IFS= read -r line; do
                (( shown < 5 )) || break
                shown=$((shown + 1))
                local line_no="${line%%:*}"
                local key="${line#*:}"
                key="${key%%=*}"
                log ERROR "  > line ${line_no}: ${key}"
            done <<< "${quoted_lines}"
            exit 1
        fi
    fi

    log SUCCESS ".env.local valid (${required_count} required vars, systemd-compatible)"
}

env_file_value() {
    local key="$1"
    awk -F= -v k="${key}" '$1 == k { value=$2; gsub(/^[ \t\"]+|[ \t\"]+$/, "", value); print value; exit }' "${DEPLOY_ENV_FILE}"
}

validate_container_path() {
    local label="$1"
    local path="$2"

    if [[ -z "${path}" ]] || [[ "${path}" != /* ]] \
        || [[ "${path}" == *".."* ]] \
        || ! [[ "${path}" =~ ^[A-Za-z0-9_./-]+$ ]]; then
        log ERROR "${label} must be a non-empty absolute container path without traversal or whitespace"
        exit 1
    fi
}

resolve_docker_tts_runtime_config() {
    local configured_reference
    local configured_voice_state
    local configured_host_reference

    configured_reference="$(env_file_value LOCAL_TTS_REFERENCE_PATH)"
    configured_voice_state="$(env_file_value LOCAL_TTS_VOICE_STATE_PATH)"
    configured_host_reference="$(env_file_value LOCAL_TTS_REFERENCE_HOST_PATH)"

    DOCKER_TTS_VOICE_STATE_PATH="${configured_voice_state:-${TTS_VOICE_STATE_PATH}}"
    validate_container_path LOCAL_TTS_VOICE_STATE_PATH "${DOCKER_TTS_VOICE_STATE_PATH}"
    if [[ "${DOCKER_TTS_VOICE_STATE_PATH}" != "${TTS_CACHE_DIR}/"* ]]; then
        log ERROR "LOCAL_TTS_VOICE_STATE_PATH must remain under ${TTS_CACHE_DIR} so voice state persists"
        exit 1
    fi

    DOCKER_TTS_REFERENCE_HOST_PATH=""
    if [[ -n "${configured_host_reference}" ]]; then
        if [[ "${configured_host_reference}" != /* ]] || [[ "${configured_host_reference}" == *$'\n'* ]]; then
            log ERROR "LOCAL_TTS_REFERENCE_HOST_PATH must be an absolute host file path"
            exit 1
        fi
        DOCKER_TTS_REFERENCE_HOST_PATH="$(realpath -e -- "${configured_host_reference}" 2>/dev/null || true)"
        if [[ -z "${DOCKER_TTS_REFERENCE_HOST_PATH}" ]] || [[ ! -f "${DOCKER_TTS_REFERENCE_HOST_PATH}" ]]; then
            log ERROR "LOCAL_TTS_REFERENCE_HOST_PATH must reference an existing regular file"
            exit 1
        fi
        if [[ "${DOCKER_TTS_REFERENCE_HOST_PATH}" =~ [[:space:]] ]] || ! [[ "${DOCKER_TTS_REFERENCE_HOST_PATH}" =~ ^[A-Za-z0-9_./-]+$ ]]; then
            log ERROR "LOCAL_TTS_REFERENCE_HOST_PATH contains characters unsafe for the generated systemd Docker command"
            exit 1
        fi
        log INFO "Resolved canonical private Pocket TTS reference host path: ${DOCKER_TTS_REFERENCE_HOST_PATH}"
        DOCKER_TTS_REFERENCE_PATH="/run/secrets/tts-reference"
    else
        DOCKER_TTS_REFERENCE_PATH="${configured_reference:-${DOCKER_BUNDLED_TTS_REFERENCE_PATH}}"
        validate_container_path LOCAL_TTS_REFERENCE_PATH "${DOCKER_TTS_REFERENCE_PATH}"
    fi

    log INFO "Resolved Pocket TTS runtime settings (private_reference=$([[ -n "${DOCKER_TTS_REFERENCE_HOST_PATH}" ]] && echo true || echo false))"
}

validate_staging_env_contract() {
    if ! is_staging_site; then
        return 0
    fi

    log STEP "Validating staging runtime env contract..."

    local expected_url="https://${STAGING_DOMAIN}"
    local site_url
    site_url="$(env_file_value SITE_URL)"

    if [[ "${site_url}" != "${expected_url}" ]]; then
        log ERROR "SITE_URL must be ${expected_url} for staging (got ${site_url:-unset})"
        exit 1
    fi

    log SUCCESS "Staging env contract OK"
}

record_previous_release() {
    if [[ -L "${DEPLOY_CURRENT_LINK}" ]]; then
        local target
        target=$(readlink "${DEPLOY_CURRENT_LINK}" 2>/dev/null || true)
        if [[ -n "${target}" ]]; then
            ROLLBACK_PREV_SHA="$(basename "${target}")"
            log DEBUG "Previous release: ${ROLLBACK_PREV_SHA}"
        fi
    fi
}

validate_static_release_layout() {
    local release_dir="$1"
    local required_file

    if [[ ! -d "${release_dir}/.next/static" ]] \
        || ! find "${release_dir}/.next/static" -type f -print -quit | grep -q .; then
        log ERROR "Release static layout is invalid: .next/static is missing or empty (${release_dir})"
        return 1
    fi

    if [[ -e "${release_dir}/public/public" ]]; then
        log ERROR "Release static layout is invalid: nested public/public directory detected (${release_dir})"
        return 1
    fi

    for required_file in \
        public/resources/aboutPhoto.webp \
        public/resources/video/jarvis-voice-agent.mp4 \
        public/resources/resume.pdf; do
        if [[ ! -s "${release_dir}/${required_file}" ]]; then
            log ERROR "Release static layout is invalid: missing or empty ${required_file} (${release_dir})"
            return 1
        fi
    done

    log SUCCESS "Release static layout validated: ${release_dir}"
}

# Hashed /_next/static files are immutable, so copying the active release's files into the
# release being activated lets HTML cached at the edge (or open tabs) from that build keep
# loading its chunks. Files the active release shipped are stamped with the copy time; files it
# had carried keep their stamp, so each build's assets drop out STATIC_CARRYOVER_DAYS after the
# build stopped serving. Best effort: failures only warn.
readonly STATIC_CARRYOVER_DAYS=3
readonly STATIC_OWN_MANIFEST=".deploy/static-own.txt"
carry_over_static_assets() {
    local release_dir="$1"
    local release_static="${release_dir}/.next/static"
    if [[ ! -f "${release_dir}/${STATIC_OWN_MANIFEST}" ]]; then
        mkdir -p "${release_dir}/.deploy"
        find "${release_static}" -type f -printf '%P\n' > "${release_dir}/${STATIC_OWN_MANIFEST}" \
            || log WARN "Could not record the static asset manifest for ${release_dir}"
    fi

    local active_dir
    active_dir="$(readlink -f "${DEPLOY_CURRENT_LINK}" 2>/dev/null || true)"
    local active_static="${active_dir}/.next/static"
    if [[ -z "${active_dir}" ]] || [[ ! -d "${active_static}" ]] || [[ "${active_static}" -ef "${release_static}" ]]; then
        return 0
    fi

    # Releases that predate the manifest only contain their own files.
    local -A own=()
    local all_own=1 rel
    if [[ -f "${active_dir}/${STATIC_OWN_MANIFEST}" ]]; then
        all_own=0
        while IFS= read -r rel; do own["${rel}"]=1; done < "${active_dir}/${STATIC_OWN_MANIFEST}"
    fi

    local listing
    listing="$(mktemp)"
    if ! find "${active_static}" -type f -printf '%P\t%T@\0' > "${listing}"; then
        log WARN "Could not list static assets in ${active_static}; skipping carry-over"
        rm -f "${listing}"
        return 0
    fi

    local cutoff=$(( $(date +%s) - STATIC_CARRYOVER_DAYS * 86400 ))
    local mtime copied=0 failed=0
    while IFS=$'\t' read -r -d '' rel mtime; do
        [[ -e "${release_static}/${rel}" ]] && continue
        if (( all_own )) || [[ -n "${own[${rel}]+x}" ]]; then
            mkdir -p "$(dirname "${release_static}/${rel}")" \
                && cp "${active_static}/${rel}" "${release_static}/${rel}" \
                && copied=$((copied + 1)) || failed=$((failed + 1))
        elif (( ${mtime%.*} >= cutoff )); then
            mkdir -p "$(dirname "${release_static}/${rel}")" \
                && cp -p "${active_static}/${rel}" "${release_static}/${rel}" \
                && copied=$((copied + 1)) || failed=$((failed + 1))
        fi
    done < "${listing}"
    rm -f "${listing}"

    log INFO "Carried over ${copied} static assets from the active release"
    if (( failed > 0 )); then
        log WARN "Could not carry over ${failed} static assets; HTML cached from the previous build may miss chunks"
    fi
}

stage_release() {
    RELEASE_ID="${RELEASE_SHA}"
    log STEP "Staging release ${RELEASE_SHA}..."

    local target="${DEPLOY_RELEASES_DIR}/${RELEASE_ID}"
    local current_target=""
    local target_real=""

    current_target=$(readlink -f "${DEPLOY_CURRENT_LINK}" 2>/dev/null || true)
    if [[ -d "${target}" ]]; then
        target_real=$(readlink -f "${target}" 2>/dev/null || true)
    fi

    if [[ -n "${current_target}" ]] && [[ -n "${target_real}" ]] && [[ "${current_target}" == "${target_real}" ]]; then
        if [[ ! -f "${target}/server.js" ]]; then
            log ERROR "Release ${RELEASE_SHA} is already active but does not contain server.js"
            log ERROR "Refusing artifact same-SHA reuse; the active release is likely an image-mode static release. Deploy a new SHA or drain/remove it manually."
            exit 1
        fi
        validate_static_release_layout "${target}" || exit 1
        log WARN "Release ${RELEASE_SHA} is already active — reusing existing staged files"
        return 0
    fi

    local staging="${DEPLOY_RELEASES_DIR}/.${RELEASE_SHA}.staging.$$"
    rm -rf "${staging}"
    mkdir -p "${staging}"
    NEW_RELEASE_DIR="${staging}"

    if [[ -d "${target}" ]]; then
        log WARN "Release ${RELEASE_SHA} already on disk but is not active — replacing after staging succeeds"
    fi

    # Copy the extracted bundle into a temp dir first so a failed copy never
    # leaves a half-populated release at the final SHA path.
    # Avoids depending on rsync, which isn't in Ubuntu minimal cloud images.
    cp -a "${RELEASE_DIR}/." "${staging}/"

    # Copy the production .env.local into the release (systemd reads it from here)
    cp "${DEPLOY_ENV_FILE}" "${staging}/.env.local"
    chmod 600 "${staging}/.env.local"
    validate_static_release_layout "${staging}" || exit 1
    carry_over_static_assets "${staging}"

    # Fix ownership: service user owns the bundle
    chown -R "${SERVICE_USER}:${SERVICE_USER}" "${staging}"

    # Ensure nginx (www-data) can traverse to read static files.
    # /opt/portfolio is not home-restricted but set +x defensively in case
    # parent dirs have 700 perms.
    chmod o+x "${DEPLOY_ROOT}" "${DEPLOY_RELEASES_DIR}" "${staging}" 2>/dev/null || true
    [[ -d "${staging}/.next/static" ]] && chmod -R o+rX "${staging}/.next/static" 2>/dev/null || true
    [[ -d "${staging}/public" ]] && chmod -R o+rX "${staging}/public" 2>/dev/null || true

    rm -rf "${target}"
    mv "${staging}" "${target}"
    NEW_RELEASE_DIR="${target}"

    local file_count
    file_count=$(find "${target}" -type f | wc -l)
    log SUCCESS "Staged ${file_count} files to ${target}"
}

image_release_id() {
    local digest="${DOCKER_IMAGE##*@sha256:}"
    printf '%s-%s\n' "${RELEASE_SHA}" "${digest:0:12}"
}

stage_image_release() {
    local release_id
    release_id="$(image_release_id)"
    RELEASE_ID="${release_id}"
    log STEP "Staging image release ${release_id}..."

    local target="${DEPLOY_RELEASES_DIR}/${release_id}"
    local staging="${DEPLOY_RELEASES_DIR}/.${release_id}.staging.$$"
    local extract_container="${SERVICE_NAME}-extract-$$"

    log INFO "Pulling image: ${DOCKER_IMAGE}"
    docker pull "${DOCKER_IMAGE}" 2>&1 | tee -a "${LOG_FILE}"
    verify_pulled_image_architecture

    if [[ -d "${target}" ]]; then
        local staged_image=""
        if [[ -f "${target}/.deploy/meta.json" ]]; then
            staged_image=$(sed -n 's/.*"image": "\([^"]*\)".*/\1/p' "${target}/.deploy/meta.json" | head -1)
        fi
        if [[ "${staged_image}" == "${DOCKER_IMAGE}" ]]; then
            validate_static_release_layout "${target}" || exit 1
            carry_over_static_assets "${target}"
            RELEASE_DIR="${target}"
            log WARN "Image release ${release_id} already exists with the same digest — reusing existing static files"
            return 0
        fi
        log ERROR "Image release identity ${release_id} already exists with inconsistent metadata"
        log ERROR "Current: ${staged_image:-unknown}"
        log ERROR "Requested: ${DOCKER_IMAGE}"
        log ERROR "Refusing to replace an immutable image release directory in place."
        exit 1
    fi

    rm -rf "${staging}"
    mkdir -p "${staging}/.next"
    NEW_RELEASE_DIR="${staging}"

    docker rm -f "${extract_container}" >/dev/null 2>&1 || true
    EXTRACT_CONTAINER="${extract_container}"

    docker create --name "${extract_container}" "${DOCKER_IMAGE}" >/dev/null

    docker cp "${extract_container}:/app/.next/static" "${staging}/.next/" \
        || { log ERROR "Could not extract .next/static from image"; exit 1; }
    docker cp "${extract_container}:/app/public" "${staging}/" \
        || { log ERROR "Could not extract public/ from image"; exit 1; }
    docker cp "${extract_container}:/app/.deploy" "${staging}/" \
        || { log ERROR "Could not extract .deploy/ from image"; exit 1; }

    validate_static_release_layout "${staging}" || exit 1

    local release_version
    release_version="$(release_meta_value "${staging}" version)"
    if ! [[ "${release_version}" =~ ^[0-9]+\.[0-9]+\.[0-9]+([+-][0-9A-Za-z.-]+)?$ ]]; then
        log ERROR "Image release metadata has an invalid package version: ${release_version:-missing}"
        exit 1
    fi

    docker rm -f "${extract_container}" >/dev/null 2>&1 || true
    EXTRACT_CONTAINER=""

    carry_over_static_assets "${staging}"

    cat > "${staging}/.deploy/meta.json" << META
{
  "sha": "${RELEASE_SHA}",
    "version": "${release_version}",
  "image": "${DOCKER_IMAGE}",
  "deployed_at": "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
}
META

    chown -R "${SERVICE_USER}:${SERVICE_USER}" "${staging}"
    chmod o+x "${DEPLOY_ROOT}" "${DEPLOY_RELEASES_DIR}" "${staging}" 2>/dev/null || true
    chmod -R o+rX "${staging}/.next/static" "${staging}/public" 2>/dev/null || true

    mv "${staging}" "${target}"
    NEW_RELEASE_DIR="${target}"

    local file_count
    file_count=$(find "${target}" -type f | wc -l)
    RELEASE_DIR="${target}"
    log SUCCESS "Staged ${file_count} static/deploy files from image to ${target}"
}

record_previous_docker_image() {
    ROLLBACK_PREV_DOCKER_IMAGE="$(docker inspect --format '{{.Config.Image}}' "${DOCKER_CONTAINER_NAME}" 2>/dev/null || true)"
    if [[ -n "${ROLLBACK_PREV_DOCKER_IMAGE}" ]]; then
        log DEBUG "Previous Docker image: ${ROLLBACK_PREV_DOCKER_IMAGE}"
    fi
}

prune_docker_images() {
    if [[ "${MODE}" != "image" ]]; then
        return 0
    fi

    acquire_host_ops_lock || return 1
    log STEP "Pruning old Docker images for ${SERVICE_NAME}..."

    local repository="${DOCKER_IMAGE%@*}"
    repository="${repository%:*}"
    if [[ -z "${repository}" ]]; then
        log WARN "Could not infer Docker repository for pruning"
        release_host_ops_lock
        return 0
    fi

    local -A protected_ids=()
    local resolved_id=""
    if ! resolved_id="$(docker image inspect --format '{{.Id}}' "${DOCKER_IMAGE}" 2>/dev/null)" || [[ -z "${resolved_id}" ]]; then
        log WARN "Could not resolve current image; skipping prune"
        release_host_ops_lock
        return 1
    fi
    protected_ids["${resolved_id}"]=1
    if [[ -n "${ROLLBACK_PREV_DOCKER_IMAGE}" ]]; then
        if ! resolved_id="$(docker image inspect --format '{{.Id}}' "${ROLLBACK_PREV_DOCKER_IMAGE}" 2>/dev/null)" || [[ -z "${resolved_id}" ]]; then
            log WARN "Could not resolve previous image; skipping prune"
            release_host_ops_lock
            return 1
        fi
        protected_ids["${resolved_id}"]=1
    fi

    # Protect every running/stopped container, including other sites and retagged images.
    local containers container_id container_images container_image
    if ! containers="$(docker ps -aq 2>/dev/null)"; then
        log WARN "Could not list host containers; skipping prune"
        release_host_ops_lock
        return 1
    fi
    while IFS= read -r container_id; do
        [[ -n "${container_id}" ]] || continue
        if ! container_images="$(docker inspect --format '{{.Image}} {{.Config.Image}}' "${container_id}" 2>/dev/null)"; then
            log WARN "Could not inspect host container; skipping prune"
            release_host_ops_lock
            return 1
        fi
        read -r resolved_id container_image <<< "${container_images}"
        [[ -n "${resolved_id}" ]] && protected_ids["${resolved_id}"]=1
        resolved_id="$(docker image inspect --format '{{.Id}}' "${container_image}" 2>/dev/null || true)"
        [[ -n "${resolved_id}" ]] && protected_ids["${resolved_id}"]=1
    done <<< "${containers}"

    # Retained releases must remain available for rollback across all sites on this host.
    local meta_file meta_image
    for meta_file in /opt/*/releases/*/.deploy/meta.json; do
        [[ -f "${meta_file}" ]] || continue
        meta_image="$(sed -n 's/.*"image"[[:space:]]*:[[:space:]]*"\([^" ]*\)".*/\1/p' "${meta_file}" | head -1)"
        if [[ -n "${meta_image}" ]]; then
            resolved_id="$(docker image inspect --format '{{.Id}}' "${meta_image}" 2>/dev/null || true)"
            [[ -n "${resolved_id}" ]] && protected_ids["${resolved_id}"]=1
        fi
    done

    # Full IDs on both sides: `docker images` truncates by default while inspect does not.
    local image_list
    if ! image_list="$(docker images --no-trunc --format '{{.Repository}} {{.ID}}')"; then
        log WARN "Could not list host images; skipping prune"
        release_host_ops_lock
        return 1
    fi
    local image_ids=()
    mapfile -t image_ids < <(
        printf '%s\n' "${image_list}" | awk -v repo="${repository}" '$1 == repo { print $2 }' | sort -u
    )

    local removed=0
    local image_id
    for image_id in "${image_ids[@]}"; do
        if [[ -z "${image_id}" ]] || [[ -n "${protected_ids[${image_id}]+x}" ]]; then
            continue
        fi
        if docker rmi "${image_id}" >/dev/null 2>&1; then
            removed=$((removed + 1))
        fi
    done

    log SUCCESS "Docker image prune complete (${removed} old ${repository} image(s) removed)"
    release_host_ops_lock
}

#===============================================================================
# ARTIFACT MODE — systemd unit (prepare → validate → activate)
#===============================================================================

prepare_systemd_unit() {
    log STEP "Preparing systemd unit (staged)..."

    local tts_environment="Environment=TTS_NODE_MODE=remote"
    local tts_hardening="ReadWritePaths=${DEPLOY_ROOT}"
    if [[ "${TTS_NODE_MODE}" == "local" ]]; then
        ensure_tts_cache_dir
        chown "${SERVICE_USER}:${SERVICE_USER}" "${TTS_CACHE_DIR}" 2>/dev/null || true
        tts_environment="Environment=TTS_NODE_MODE=local
Environment=LOCAL_TTS_CACHE_DIR=${TTS_CACHE_DIR}
Environment=LOCAL_TTS_REFERENCE_PATH=${ARTIFACT_TTS_REFERENCE_PATH}
Environment=LOCAL_TTS_VOICE_STATE_PATH=${TTS_VOICE_STATE_PATH}
Environment=LOCAL_TTS_INTRA_OP_THREADS=1
Environment=LOCAL_TTS_INTER_OP_THREADS=1
Environment=OMP_NUM_THREADS=1
Environment=MKL_NUM_THREADS=1
Environment=HF_HUB_CACHE=${TTS_CACHE_DIR}"
        tts_hardening="CacheDirectory=${SERVICE_NAME}/pocket-tts
ReadWritePaths=${DEPLOY_ROOT} ${TTS_CACHE_DIR}"
    fi

    local node_bin
    node_bin=$(command -v node)

    STAGED_SYSTEMD_UNIT="$(mktemp "/tmp/${SERVICE_NAME}.service.XXXXXX")"

    cat > "${STAGED_SYSTEMD_UNIT}" << UNIT
[Unit]
Description=Next.js — ${DOMAIN}
After=network.target
Wants=network.target

[Service]
Type=simple
User=${SERVICE_USER}
WorkingDirectory=${DEPLOY_CURRENT_LINK}

# Environment — file lives inside the release, injected at deploy time
${tts_environment}
EnvironmentFile=-${DEPLOY_CURRENT_LINK}/.env.local
Environment=NODE_ENV=production
Environment=PORT=${NEXTJS_PORT}
Environment=HOSTNAME=0.0.0.0
Environment=NODE_OPTIONS="--max-old-space-size=${NODE_HEAP_MB}"

ExecStart=${node_bin} server.js
Restart=on-failure
RestartSec=5
TimeoutStartSec=60
TimeoutStopSec=15

# ── Resource Limits ──
MemoryHigh=${MEMORY_HIGH_MB}M
MemoryMax=${MEMORY_MAX_MB}M
CPUQuota=${CPU_QUOTA_PERCENT}%
OOMScoreAdjust=500
Nice=${SERVICE_NICE}
IOSchedulingClass=best-effort
IOSchedulingPriority=4

# ── Security Hardening ──
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=read-only
${tts_hardening}
PrivateTmp=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectControlGroups=true
RestrictRealtime=true
RestrictSUIDSGID=true

# ── Logging ──
StandardOutput=journal
StandardError=journal
SyslogIdentifier=${SERVICE_NAME}
LogRateLimitIntervalSec=30
LogRateLimitBurst=100

KillMode=control-group

[Install]
WantedBy=multi-user.target
UNIT

    chmod 644 "${STAGED_SYSTEMD_UNIT}"
    log SUCCESS "systemd unit staged at ${STAGED_SYSTEMD_UNIT}"
}

docker_cpu_quota() {
    awk "BEGIN { printf \"%.2f\", ${CPU_QUOTA_PERCENT}/100 }"
}

prepare_docker_systemd_unit() {
    log STEP "Preparing Docker systemd unit (staged)..."

    local docker_bin
    local docker_tts_runtime_args
    docker_bin=$(command -v docker)
    local docker_cpus
    docker_cpus=$(docker_cpu_quota)
    docker_tts_runtime_args="--env TTS_NODE_MODE=remote"
    if [[ "${TTS_NODE_MODE}" == "local" ]]; then
        resolve_docker_tts_runtime_config
        docker_tts_runtime_args="--env TTS_NODE_MODE=local --env LOCAL_TTS_CACHE_DIR=${TTS_CACHE_DIR} --env LOCAL_TTS_REFERENCE_HOST_PATH= --env LOCAL_TTS_REFERENCE_PATH=${DOCKER_TTS_REFERENCE_PATH} --env LOCAL_TTS_VOICE_STATE_PATH=${DOCKER_TTS_VOICE_STATE_PATH} --env LOCAL_TTS_INTRA_OP_THREADS=1 --env LOCAL_TTS_INTER_OP_THREADS=1 --env OMP_NUM_THREADS=1 --env MKL_NUM_THREADS=1 --env HF_HUB_CACHE=${TTS_CACHE_DIR} --volume ${TTS_CACHE_DIR}:${TTS_CACHE_DIR}"
        if [[ -n "${DOCKER_TTS_REFERENCE_HOST_PATH}" ]]; then
            docker_tts_runtime_args+=" --volume ${DOCKER_TTS_REFERENCE_HOST_PATH}:/run/secrets/tts-reference:ro"
        fi
        ensure_tts_cache_dir
        chown -R "${DOCKER_CACHE_UID}:${DOCKER_CACHE_GID}" "${TTS_CACHE_DIR}" 2>/dev/null || true
        chmod 775 "${TTS_CACHE_DIR}" 2>/dev/null || true
    fi

    STAGED_SYSTEMD_UNIT="$(mktemp "/tmp/${SERVICE_NAME}.service.XXXXXX")"

    cat > "${STAGED_SYSTEMD_UNIT}" << UNIT
[Unit]
Description=Next.js Docker container — ${DOMAIN}
After=network-online.target docker.service
Wants=network-online.target
Requires=docker.service

[Service]
Type=simple
WorkingDirectory=${DEPLOY_CURRENT_LINK}

ExecStartPre=-${docker_bin} rm -f ${DOCKER_CONTAINER_NAME}
ExecStart=${docker_bin} run --name ${DOCKER_CONTAINER_NAME} --rm --pull=never \
  --cap-drop=ALL \
  --security-opt=no-new-privileges:true \
  --pids-limit=256 \
  --oom-score-adj=500 \
  --log-driver=json-file \
  --log-opt max-size=10m \
  --log-opt max-file=2 \
  --env-file ${DEPLOY_ENV_FILE} \
  --env NODE_ENV=production \
  --env PORT=${NEXTJS_PORT} \
  --env HOSTNAME=0.0.0.0 \
  --env NODE_OPTIONS=--max-old-space-size=${NODE_HEAP_MB} \
    ${docker_tts_runtime_args} \
  --publish 127.0.0.1:${NEXTJS_PORT}:${NEXTJS_PORT}/tcp \
  --memory ${MEMORY_MAX_MB}m \
  --memory-reservation ${MEMORY_HIGH_MB}m \
  --cpus ${docker_cpus} \
  --label com.whoisdhruv.service=${SERVICE_NAME} \
  --label com.whoisdhruv.sha=${RELEASE_SHA} \
  ${DOCKER_IMAGE}
ExecStop=${docker_bin} stop -t 15 ${DOCKER_CONTAINER_NAME}
ExecStopPost=-${docker_bin} rm -f ${DOCKER_CONTAINER_NAME}
Restart=on-failure
RestartSec=5
TimeoutStartSec=90
TimeoutStopSec=30

# Docker owns the container cgroup; resource controls are applied through
# docker run flags above so they follow the app process, not just docker CLI.
OOMScoreAdjust=500
Nice=${SERVICE_NICE}
NoNewPrivileges=true
PrivateTmp=true
KillMode=process

# ── Logging ──
StandardOutput=journal
StandardError=journal
SyslogIdentifier=${SERVICE_NAME}
LogRateLimitIntervalSec=30
LogRateLimitBurst=100

[Install]
WantedBy=multi-user.target
UNIT

    chmod 644 "${STAGED_SYSTEMD_UNIT}"
    log SUCCESS "Docker systemd unit staged at ${STAGED_SYSTEMD_UNIT}"
}

backup_existing_systemd() {
    if [[ -f "${SYSTEMD_UNIT}" ]]; then
        ROLLBACK_SYSTEMD_BACKUP="${BACKUP_DIR}/systemd-${SERVICE_NAME}.backup.$(date +%Y%m%d-%H%M%S)"
        cp "${SYSTEMD_UNIT}" "${ROLLBACK_SYSTEMD_BACKUP}"
        log DEBUG "systemd backup: ${ROLLBACK_SYSTEMD_BACKUP}"
    fi
}

activate_systemd_unit() {
    log STEP "Activating systemd unit..."
    cp "${STAGED_SYSTEMD_UNIT}" "${SYSTEMD_UNIT}"
    ROLLBACK_SYSTEMD_ACTIVATED=true
    systemctl daemon-reload
    systemctl enable "${SERVICE_NAME}" &>/dev/null || true
    log SUCCESS "systemd unit active"
}

#===============================================================================
# ARTIFACT MODE — nginx (prepare → validate → activate)
#===============================================================================

ensure_nginx_zones() {
    # The nginx template references limit_req_zone names `api` and `general` which
    # must be defined in http{} context. If they don't exist on the VM already,
    # nginx -t would fail. Write them defensively to conf.d/<service>-zones.conf
    # (conf.d is auto-included by Ubuntu's default nginx.conf at http level).
    #
    # If zones are already defined elsewhere with the same name, nginx will fail
    # on duplicate-zone error. Detect that case and skip.

    acquire_host_ops_lock || return 1
    log STEP "Ensuring nginx rate-limit zones exist..."

    local global_has_api=false
    local global_has_general=false
    local file_has_api=false
    local file_has_general=false

    if grep -rqE '^[[:space:]]*limit_req_zone[^;]+zone=api:' /etc/nginx/ 2>/dev/null; then
        global_has_api=true
    fi
    if grep -rqE '^[[:space:]]*limit_req_zone[^;]+zone=general:' /etc/nginx/ 2>/dev/null; then
        global_has_general=true
    fi

    if [[ -f "${NGINX_ZONES_CONF}" ]]; then
        if grep -qE '^[[:space:]]*limit_req_zone[^;]+zone=api:' "${NGINX_ZONES_CONF}" 2>/dev/null; then
            file_has_api=true
        fi
        if grep -qE '^[[:space:]]*limit_req_zone[^;]+zone=general:' "${NGINX_ZONES_CONF}" 2>/dev/null; then
            file_has_general=true
        fi
    fi

    if [[ "${global_has_api}" == "true" ]] && [[ "${global_has_general}" == "true" ]]; then
        log DEBUG "limit_req_zone api/general already defined — skipping"
        release_host_ops_lock
        return 0
    fi

    {
        cat << 'ZONES'
# Rate-limit zones (shared across all server blocks).
# Defined in http{} via conf.d/ auto-include.
ZONES
        if [[ "${file_has_api}" == "true" ]] || [[ "${global_has_api}" != "true" ]]; then
            printf '%s\n' 'limit_req_zone $binary_remote_addr zone=api:10m rate=5r/s;'
        fi
        if [[ "${file_has_general}" == "true" ]] || [[ "${global_has_general}" != "true" ]]; then
            printf '%s\n' 'limit_req_zone $binary_remote_addr zone=general:10m rate=10r/s;'
        fi
    } > "${NGINX_ZONES_CONF}"
    chmod 644 "${NGINX_ZONES_CONF}"
    log SUCCESS "Wrote ${NGINX_ZONES_CONF}"
    release_host_ops_lock
}

append_private_tts_gateway() {
    local output_file="$1"
    [[ "${TTS_NODE_MODE}" == "local" ]] || return 0

    cat >> "${output_file}" << GATEWAY

# Private Pocket TTS gateway for remote portfolio nodes.
server {
    listen ${TTS_PRIVATE_LISTEN};
    server_name _;

    location = /api/tts {
        if (\$http_x_portfolio_tts_token != "${TTS_BACKEND_TOKEN}") { return 403; }
        allow 127.0.0.1;
GATEWAY
    local client
    IFS=',' read -ra tts_clients <<< "${TTS_ALLOWED_CLIENTS}"
    for client in "${tts_clients[@]}"; do
        printf '        allow %s;\n' "${client}" >> "${output_file}"
    done
    cat >> "${output_file}" << GATEWAY
        deny all;
        proxy_pass http://${SERVICE_NAME}_backend;
        proxy_http_version 1.1;
        proxy_set_header Connection '';
        proxy_set_header Host \$host;
        proxy_set_header Origin \$http_origin;
        proxy_set_header X-Real-IP \$http_x_real_ip;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Host \$host;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_buffering off;
        proxy_cache off;
        proxy_connect_timeout 10s;
        proxy_send_timeout 120s;
        proxy_read_timeout 120s;
        chunked_transfer_encoding on;
    }
}
GATEWAY
}

render_nginx_template() {
    local tmpl="$1"
    local output_file="$2"
    local standalone_dir="$3"
    local tts_proxy_target="http://${SERVICE_NAME}_backend"
    local tts_proxy_token_header='# Local TTS requests remain on this site upstream.'
    if [[ "${TTS_NODE_MODE}" == "remote" ]]; then
        tts_proxy_target="${TTS_BACKEND_URL}"
        tts_proxy_token_header='proxy_set_header X-Portfolio-TTS-Token __TTS_BACKEND_TOKEN__;'
    fi

    sed -e "s|__DOMAIN__|${DOMAIN}|g" \
        -e "s|__NEXTJS_PORT__|${NEXTJS_PORT}|g" \
        -e "s|__SERVICE_NAME__|${SERVICE_NAME}|g" \
        -e "s|__SSL_CERT__|${SSL_CERT}|g" \
        -e "s|__SSL_KEY__|${SSL_KEY}|g" \
        -e "s|__STANDALONE_DIR__|${standalone_dir}|g" \
        -e "s|__TTS_PROXY_TARGET__|${tts_proxy_target}|g" \
        -e "s|__TTS_PROXY_TOKEN_HEADER__|${tts_proxy_token_header}|g" \
        "${tmpl}" > "${output_file}"
    if [[ "${TTS_NODE_MODE}" == "remote" ]]; then
        local token_rendered
        token_rendered=$(mktemp "/tmp/${SERVICE_NAME}-nginx-token.XXXXXX")
        chmod 600 "${token_rendered}"
        local line
        while IFS= read -r line || [[ -n "${line}" ]]; do
            printf '%s\n' "${line//__TTS_BACKEND_TOKEN__/${TTS_BACKEND_TOKEN}}"
        done < "${output_file}" > "${token_rendered}"
        mv -f "${token_rendered}" "${output_file}"
    fi
    append_private_tts_gateway "${output_file}"
}

prepare_nginx_config() {
    log STEP "Preparing nginx config (staged)..."

    local tmpl="${RELEASE_DIR}/.deploy/${NGINX_CONF_TEMPLATE}"
    if [[ ! -f "${tmpl}" ]]; then
        log ERROR "nginx template missing in release: ${tmpl}"
        exit 1
    fi

    STAGED_NGINX_CONF="$(mktemp "/tmp/${SERVICE_NAME}-nginx.conf.XXXXXX")"

    # Point at the atomic symlink so configs survive release swaps.
    render_nginx_template "${tmpl}" "${STAGED_NGINX_CONF}" "${DEPLOY_CURRENT_LINK}"

    chmod 600 "${STAGED_NGINX_CONF}"
    chown root:root "${STAGED_NGINX_CONF}"
    log SUCCESS "nginx config staged at ${STAGED_NGINX_CONF}"
}

validate_staged_nginx() {
    # Validate in a sandboxed nginx prefix — the live config is never touched.
    # If this process dies mid-validation (SIGKILL, OOM), nothing on disk changes.
    log STEP "Validating staged nginx config (sandboxed)..."

    local sandbox
    sandbox="$(mktemp -d "/tmp/${SERVICE_NAME}-nginx-test.XXXXXX")"

    # Guarantee cleanup on ANY exit from this function (success, failure, signal).
    # RETURN trap scope is function-local, so we don't disturb the global EXIT trap.
    # shellcheck disable=SC2064
    trap "rm -rf '${sandbox}'" RETURN

    mkdir -p "${sandbox}/conf.d" "${sandbox}/sites-enabled" "${sandbox}/logs"

    # nullglob so empty directories don't leave the raw pattern as a "filename"
    shopt -s nullglob

    # Mirror http-level snippets. Strip `limit_req_zone` lines — we hoist
    # those into the sandbox nginx.conf explicitly below to guarantee the
    # staged site config's `limit_req zone=...` references resolve, regardless
    # of whether the real VM declares the zones in nginx.conf (which we don't
    # mirror) or in conf.d (which we do). Stripping here avoids "duplicate
    # zone" errors when re-declaring in nginx.conf.
    local f
    for f in /etc/nginx/conf.d/*.conf; do
        grep -vE '^[[:space:]]*limit_req_zone[[:space:]]' "${f}" \
            > "${sandbox}/conf.d/$(basename "${f}")"
    done

    # Mirror dynamically-loaded modules (brotli, headers-more, etc.) — these are
    # declared in nginx.conf via `load_module` at main context. If the staged
    # site config uses a directive from one of these modules and we don't
    # load them in the sandbox, validation passes here but fails on activation.
    local load_module_lines=""
    local modf
    for modf in /etc/nginx/modules-enabled/*.conf; do
        load_module_lines+="$(cat "${modf}")"$'\n'
    done

    shopt -u nullglob

    # Stage the candidate site config
    cp "${STAGED_NGINX_CONF}" "${sandbox}/sites-enabled/${SERVICE_NAME}"

    # Build the sandbox's nginx.conf. Using printf + a quoted heredoc so that
    # `$binary_remote_addr` in the rate-limit zone declarations stays literal
    # (bash would otherwise try to expand it and produce a broken directive).
    {
        printf '%s\n' "${load_module_lines}"
        cat <<'SANDBOX_HEAD'
events {
    worker_connections 1024;
}
http {
    default_type application/octet-stream;
    include /etc/nginx/mime.types;

    # Rate-limit zones required by the site template. Declared here so the
    # sandbox validates against a known-good definition regardless of where
    # the real VM declares them (nginx.conf vs conf.d). Duplicates in
    # conf.d/ are stripped above to prevent collisions.
    limit_req_zone $binary_remote_addr zone=api:10m rate=5r/s;
    limit_req_zone $binary_remote_addr zone=general:10m rate=10r/s;

SANDBOX_HEAD
        printf '    include %s/conf.d/*.conf;\n' "${sandbox}"
        printf '    include %s/sites-enabled/*;\n' "${sandbox}"
        printf '}\n'
    } > "${sandbox}/nginx.conf"

    local test_out
    if ! test_out=$(nginx -t -c "${sandbox}/nginx.conf" -p "${sandbox}/" 2>&1); then
        log ERROR "nginx -t FAILED on staged config:"
        echo "${test_out}" | head -30 | while IFS= read -r line; do
            log ERROR "  ${line}"
        done
        rm -rf "${sandbox}"
        exit 1
    fi

    log SUCCESS "nginx -t passed on staged config"
}

backup_existing_nginx() {
    if [[ -f "${NGINX_ACTIVE_CONF}" ]]; then
        ROLLBACK_NGINX_BACKUP="${BACKUP_DIR}/${SERVICE_NAME}.backup.$(date +%Y%m%d-%H%M%S)"
        cp "${NGINX_ACTIVE_CONF}" "${ROLLBACK_NGINX_BACKUP}"
        chmod 600 "${ROLLBACK_NGINX_BACKUP}"
        chown root:root "${ROLLBACK_NGINX_BACKUP}"
        log DEBUG "nginx backup: ${ROLLBACK_NGINX_BACKUP}"
    fi
}

activate_nginx_config() {
    if [[ "${SKIP_NGINX}" == "true" ]]; then
        log WARN "Skipping nginx activation (--skip-nginx)"
        return 0
    fi
    acquire_host_ops_lock || return 1
    log STEP "Activating nginx config..."

    install -m 600 -o root -g root "${STAGED_NGINX_CONF}" "${NGINX_ACTIVE_CONF}"

    # Ensure site is enabled
    local symlink="${NGINX_SITES_ENABLED}/${SERVICE_NAME}"
    if [[ ! -L "${symlink}" ]]; then
        ln -sf "${NGINX_ACTIVE_CONF}" "${symlink}"
        log DEBUG "Created enabled-site symlink: ${symlink}"
    fi

    ROLLBACK_NGINX_ACTIVATED=true

    # Proxy cache dir
    mkdir -p "/var/cache/nginx/${SERVICE_NAME}"
    chown www-data:www-data "/var/cache/nginx/${SERVICE_NAME}"

    # Re-test with the live config now in place (belt & suspenders)
    if ! nginx -t &>/dev/null; then
        log ERROR "nginx -t failed at activation time (should not happen — validated earlier)"
        if [[ -n "${ROLLBACK_NGINX_BACKUP}" ]] && [[ -f "${ROLLBACK_NGINX_BACKUP}" ]]; then
            cp "${ROLLBACK_NGINX_BACKUP}" "${NGINX_ACTIVE_CONF}" || true
        else
            rm -f "${NGINX_ACTIVE_CONF}" "${symlink}" || true
        fi
        exit 1
    fi

    log SUCCESS "nginx config activated (reload deferred until after service up)"
    release_host_ops_lock
}

#===============================================================================
# ARTIFACT MODE — atomic symlink swap + service start
#===============================================================================

atomic_symlink_swap() {
    if [[ -z "${RELEASE_ID}" ]]; then
        log ERROR "Cannot activate release: RELEASE_ID is empty"
        exit 1
    fi
    log STEP "Atomic symlink swap → ${RELEASE_ID}..."

    local target="${DEPLOY_RELEASES_DIR}/${RELEASE_ID}"
    local tmp="${DEPLOY_CURRENT_LINK}.tmp.$$"

    # Two-step for atomic replace on ext4/xfs via rename(2):
    #   1. Create temp symlink (fresh, definitely points to target)
    #   2. mv -T replaces current atomically
    ln -sfn "${target}" "${tmp}"
    mv -Tf "${tmp}" "${DEPLOY_CURRENT_LINK}"

    ROLLBACK_SYMLINK_FLIPPED=true
    log SUCCESS "current -> ${target}"
}

start_service() {
    log STEP "Starting ${SERVICE_NAME}..."

    systemctl start "${SERVICE_NAME}"

    log DEBUG "Waiting up to ${HEALTH_CHECK_RETRIES}s for port ${NEXTJS_PORT}..."
    local i=0
    while [[ $i -lt ${HEALTH_CHECK_RETRIES} ]]; do
        if curl -sf -o /dev/null --max-time 2 "http://127.0.0.1:${NEXTJS_PORT}/" 2>/dev/null; then
            log SUCCESS "Service responding on port ${NEXTJS_PORT} (${i}s)"
            return 0
        fi
        i=$((i + 1))
        sleep 1
    done

    log ERROR "Service failed to start within ${HEALTH_CHECK_RETRIES}s"
    journalctl -u "${SERVICE_NAME}" --no-pager -n 30 2>&1 | tee -a "${LOG_FILE}"
    return 1
}

tts_health_check() {
    log STEP "Verifying Pocket TTS through the public HTTPS nginx route..."

    local response_file
    response_file=$(mktemp "/tmp/${SERVICE_NAME}-tts-health.XXXXXX")
    local status_code="000"
    local status_ready=false
    local attempt
    for attempt in {1..10}; do
        status_code=$(curl -sS -o "${response_file}" -w "%{http_code}" --max-time "${LOCAL_TTS_HEALTH_TIMEOUT}" \
            -H "Origin: https://${DOMAIN}" \
            -H "Sec-Fetch-Site: same-origin" \
            --resolve "${DOMAIN}:443:127.0.0.1" \
            "https://${DOMAIN}/api/tts?warm=1" -k 2>>"${LOG_FILE}" || echo "000")
        if [[ "${status_code}" == "200" ]] && grep -q '"ok":true' "${response_file}" && grep -q '"warm":true' "${response_file}"; then
            status_ready=true
            break
        fi
        if (( attempt < 10 )); then
            sleep 1
        fi
    done
    if [[ "${status_ready}" != "true" ]]; then
        rm -f "${response_file}"
        log ERROR "Public Pocket TTS status check failed after ${attempt} attempts (HTTP ${status_code})"
        return 1
    fi

    local http_code="000"
    if ! http_code=$(curl -sS -o "${response_file}" -w "%{http_code}" \
        --max-time "${LOCAL_TTS_HEALTH_TIMEOUT}" \
        -X POST \
        -H "Accept: application/x-ndjson" \
        -H "Content-Type: application/json" \
        -H "Origin: https://${DOMAIN}" \
        -H "Sec-Fetch-Site: same-origin" \
        --data '{"text":"Deployment voice readiness check.","stream":true}' \
        --resolve "${DOMAIN}:443:127.0.0.1" \
        "https://${DOMAIN}/api/tts" -k 2>>"${LOG_FILE}"); then
        rm -f "${response_file}"
        log ERROR "Pocket TTS readiness request failed"
        return 1
    fi

    if [[ "${http_code}" != "200" ]] \
        || ! grep -q '"type":"ready"' "${response_file}" \
        || ! grep -q '"type":"chunk"' "${response_file}" \
        || ! grep -q '"type":"done"' "${response_file}"; then
        rm -f "${response_file}"
        log ERROR "Pocket TTS readiness response was incomplete (HTTP ${http_code})"
        return 1
    fi

    rm -f "${response_file}"
    log SUCCESS "Pocket TTS synthesized a streaming response"
}

private_tts_gateway_health_check() {
    [[ "${TTS_NODE_MODE}" == "local" ]] || return 0

    log STEP "Verifying the private Pocket TTS gateway status path..."
    local response_file
    response_file=$(mktemp "/tmp/${SERVICE_NAME}-tts-private-health.XXXXXX")
    local http_code="000"
    local status_ready=false
    local attempt
    for attempt in {1..10}; do
        http_code=$(curl -sS -o "${response_file}" -w "%{http_code}" --max-time "${LOCAL_TTS_HEALTH_TIMEOUT}" \
            --interface 127.0.0.1 \
            -H "X-Portfolio-TTS-Token: ${TTS_BACKEND_TOKEN}" \
            -H "Origin: https://${DOMAIN}" \
            "http://${TTS_PRIVATE_LISTEN}/api/tts?warm=1" 2>>"${LOG_FILE}" || echo "000")
        if [[ "${http_code}" == "200" ]] && grep -q '"ok":true' "${response_file}" && grep -q '"warm":true' "${response_file}"; then
            status_ready=true
            break
        fi
        if (( attempt < 10 )); then
            sleep 1
        fi
    done
    if [[ "${status_ready}" != "true" ]]; then
        rm -f "${response_file}"
        log ERROR "Private Pocket TTS gateway status check failed after ${attempt} attempts (HTTP ${http_code})"
        return 1
    fi

    http_code=$(curl -sS -o "${response_file}" -w "%{http_code}" \
        --max-time "${LOCAL_TTS_HEALTH_TIMEOUT}" --interface 127.0.0.1 \
        -X POST \
        -H "X-Portfolio-TTS-Token: ${TTS_BACKEND_TOKEN}" \
        -H "Accept: application/x-ndjson" \
        -H "Content-Type: application/json" \
        -H "Origin: https://${DOMAIN}" \
        --data '{"text":"Private gateway readiness check.","stream":true}' \
        "http://${TTS_PRIVATE_LISTEN}/api/tts" 2>>"${LOG_FILE}" || echo "000")
    if [[ "${http_code}" != "200" ]] \
        || ! grep -q '"type":"ready"' "${response_file}" \
        || ! grep -q '"type":"chunk"' "${response_file}" \
        || ! grep -q '"type":"done"' "${response_file}"; then
        rm -f "${response_file}"
        log ERROR "Private Pocket TTS gateway synthesis check failed (HTTP ${http_code})"
        return 1
    fi
    rm -f "${response_file}"
    log SUCCESS "Private Pocket TTS gateway status and synthesis paths are ready"
}

reload_nginx() {
    if [[ "${SKIP_NGINX}" == "true" ]]; then
        return 0
    fi
    acquire_host_ops_lock || return 1
    log STEP "Reloading nginx..."
    systemctl reload nginx 2>&1 | tee -a "${LOG_FILE}" \
        || { release_host_ops_lock; log ERROR "nginx reload failed"; return 1; }
    if ! systemctl is-active --quiet nginx; then
        release_host_ops_lock
        log ERROR "nginx is not running after reload!"
        return 1
    fi
    log SUCCESS "nginx reloaded"
    release_host_ops_lock
}

clear_nginx_proxy_cache() {
    if [[ "${SKIP_NGINX}" == "true" ]]; then
        return 0
    fi

    local cache_dir="/var/cache/nginx/${SERVICE_NAME}"
    if [[ ! -d "${cache_dir}" ]]; then
        return 0
    fi

    log STEP "Clearing nginx proxy cache for ${SERVICE_NAME}..."
    find "${cache_dir}" -mindepth 1 -maxdepth 1 -exec rm -rf {} + 2>/dev/null || true
    log SUCCESS "nginx proxy cache cleared"
}

#===============================================================================
# ARTIFACT MODE — post-deploy housekeeping
#===============================================================================

trim_old_releases() {
    log STEP "Trimming old releases (keeping last ${RELEASE_RETENTION_COUNT})..."

    # List releases by modification time, skip the newest N, delete the rest.
    # Never touch the active release or the one this run would roll back to.
    local current_target
    current_target=$(readlink "${DEPLOY_CURRENT_LINK}" 2>/dev/null || true)
    local current_release_id=""
    [[ -n "${current_target}" ]] && current_release_id="$(basename "${current_target}")"

    mapfile -t releases < <(
        find "${DEPLOY_RELEASES_DIR}" -mindepth 1 -maxdepth 1 -type d -printf '%T@ %f\n' \
            | sort -rn | awk '{print $2}'
    )

    local kept=0
    for rel in "${releases[@]}"; do
        if [[ "${rel}" == "${current_release_id}" ]] || [[ "${rel}" == "${ROLLBACK_PREV_SHA}" ]] \
            || [[ ${kept} -lt ${RELEASE_RETENTION_COUNT} ]]; then
            kept=$((kept + 1))
            continue
        fi
        log DEBUG "Removing old release: ${rel}"
        rm -rf "${DEPLOY_RELEASES_DIR:?}/${rel}"
    done

    log SUCCESS "Releases retained: $(find "${DEPLOY_RELEASES_DIR}" -mindepth 1 -maxdepth 1 -type d | wc -l)"
}

update_deploy_symlink() {
    # Re-point /usr/local/bin/deployWebsite to the deploy.sh in the current release.
    # Optional but useful: if anyone ever runs `sudo deployWebsite` on the VM,
    # they get the deploy.sh that matches the currently-running bundle.
    local target="${DEPLOY_CURRENT_LINK}/.deploy/deploy.sh"
    if [[ -f "${target}" ]]; then
        ln -sfn "${target}" "/usr/local/bin/deployWebsite" 2>/dev/null || \
            log DEBUG "Could not update /usr/local/bin/deployWebsite symlink (non-fatal)"
    fi
}

cleanup_orphaned_legacy() {
    # After we've accumulated >=2 successful artifact releases, the legacy
    # git-based bundle at $PROJECT_ROOT/.next and node_modules/ is dead weight
    # (~100-200MB). Reclaim it.

    local release_count
    release_count=$(find "${DEPLOY_RELEASES_DIR}" -mindepth 1 -maxdepth 1 -type d | wc -l)

    if [[ ${release_count} -ge 2 ]]; then
        if [[ -d "${LEGACY_STANDALONE_DIR}" ]] || [[ -d "${PROJECT_ROOT}/node_modules" ]]; then
            log STEP "Cleaning up legacy ${PROJECT_ROOT} build artifacts..."
            rm -rf "${LEGACY_STANDALONE_DIR}" "${PROJECT_ROOT}/node_modules" 2>/dev/null || true
            log SUCCESS "Legacy artifacts removed"
        fi
    fi
}

#===============================================================================
# ARTIFACT MODE — orchestration
#===============================================================================

artifact_deploy() {
    log INFO "Mode: artifact (sha=${RELEASE_SHA}, release_dir=${RELEASE_DIR})"

    # Sanity on release contents
    [[ -f "${RELEASE_DIR}/server.js" ]] || { log ERROR "server.js missing in release dir"; exit 1; }
    [[ -f "${RELEASE_DIR}/.deploy/${NGINX_CONF_TEMPLATE}" ]] || \
        { log ERROR "nginx template missing in release: ${RELEASE_DIR}/.deploy/${NGINX_CONF_TEMPLATE}"; exit 1; }

    # Preflight
    check_ssl_certs

    # Bootstrap /opt/<service>/ on first run (or no-op if already set up)
    first_run_bootstrap
    validate_env_file
    validate_staging_env_contract
    record_previous_release

    # Stage new release on disk (does NOT activate yet)
    stage_release

    # Prepare staged configs
    prepare_systemd_unit
    prepare_nginx_config

    # Validate nginx config BEFORE any mutation — catches template errors,
    # missing SSL paths, bad placeholder substitution.
    ensure_nginx_zones
    validate_staged_nginx

    # Backup existing configs (for rollback)
    backup_existing_systemd
    backup_existing_nginx

    # ── MUTATION SEQUENCE ─────────────────────────────────────────────────────
    # Critical ordering:
    #   1. Everything that can be validated → validate first (above)
    #   2. Symlink must be created BEFORE nginx config references it (to avoid
    #      a window where nginx config points at a non-existent path)
    #   3. Service start AFTER symlink swap (so it runs the new release)
    #   4. nginx reload is LAST; the staged config already passed `nginx -t`,
    #      so a failed reload fails the deploy and triggers rollback
    # If anything below fails, cleanup() rolls back via ROLLBACK_* flags.

    kill_orphaned_processes

    # Stop service before symlink swap so there are no open FDs into the
    # old release dir at the moment of swap.
    if systemctl is-active --quiet "${SERVICE_NAME}" 2>/dev/null; then
        log DEBUG "Stopping ${SERVICE_NAME}..."
        ROLLBACK_SERVICE_STOPPED=true
        systemctl stop "${SERVICE_NAME}" 2>/dev/null || true
        sleep 2
    fi

    # Activate NEW systemd unit (WorkingDirectory=DEPLOY_CURRENT_LINK).
    # The unit is on disk but the service is stopped — no effect yet.
    activate_systemd_unit

    # Flip the symlink atomically — AFTER this, DEPLOY_CURRENT_LINK points at
    # the new release. Must happen before the nginx config that references it
    # goes live, so nginx never sees a dangling path.
    atomic_symlink_swap

    # Activate NEW nginx config (references DEPLOY_CURRENT_LINK, which now
    # points at the new release). Not reloaded yet — just staged to disk.
    activate_nginx_config

    # Start service. If this fails, cleanup() rolls back symlink + systemd.
    # nginx stays on whatever config was active at entry (config file is
    # already replaced, but nginx-in-memory still runs the old config — the
    # rollback trap restores the old file for when nginx IS next reloaded).
    if ! start_service; then
        log ERROR "Service did not come up healthy"
        exit 1
    fi

    clear_nginx_proxy_cache

    # Service is up on the new release. Now reload nginx to adopt the new
    # config. The staged config already passed `nginx -t`, so a failed reload
    # means nginx is unhealthy: fail and roll back rather than report a stale
    # routing policy as a successful deploy.
    if ! reload_nginx; then
        log ERROR "nginx reload failed; rolling back."
        exit 1
    fi

    private_tts_gateway_health_check
    tts_health_check

    # Final health check, then housekeeping: pruning before it could delete the rollback target.
    health_check

    trim_old_releases || log WARN "trim_old_releases had issues (non-fatal)"
    update_deploy_symlink
    cleanup_orphaned_legacy || log WARN "legacy cleanup had issues (non-fatal)"
}

image_deploy() {
    log INFO "Mode: image (sha=${RELEASE_SHA}, image=${DOCKER_IMAGE})"

    check_ssl_certs

    # Bootstrap /opt/<service>/ on first run (or no-op if already set up)
    first_run_bootstrap
    validate_env_file
    validate_staging_env_contract
    record_previous_release
    record_previous_docker_image

    # Pull image and extract nginx-visible static assets/deploy template.
    stage_image_release

    # Prepare staged configs from files extracted from the exact image digest.
    prepare_docker_systemd_unit
    prepare_nginx_config

    ensure_nginx_zones
    validate_staged_nginx

    backup_existing_systemd
    backup_existing_nginx

    if systemctl is-active --quiet "${SERVICE_NAME}" 2>/dev/null; then
        log DEBUG "Stopping ${SERVICE_NAME}..."
        ROLLBACK_SERVICE_STOPPED=true
        systemctl stop "${SERVICE_NAME}" 2>/dev/null || true
        sleep 2
    fi
    docker rm -f "${DOCKER_CONTAINER_NAME}" >/dev/null 2>&1 || true
    kill_orphaned_processes

    activate_systemd_unit
    atomic_symlink_swap
    activate_nginx_config

    if ! start_service; then
        log ERROR "Containerized service did not come up healthy"
        exit 1
    fi

    clear_nginx_proxy_cache

    if ! reload_nginx; then
        log ERROR "nginx reload failed; rolling back."
        exit 1
    fi

    private_tts_gateway_health_check
    tts_health_check

    health_check

    trim_old_releases || log WARN "trim_old_releases had issues (non-fatal)"
    prune_docker_images || log WARN "Docker image pruning had issues (non-fatal)"
    update_deploy_symlink
    cleanup_orphaned_legacy || log WARN "legacy cleanup had issues (non-fatal)"
}

#===============================================================================
# ROLLBACK MODE — restore a retained image/artifact release
#===============================================================================

current_release_id() {
    if [[ ! -L "${DEPLOY_CURRENT_LINK}" ]]; then
        return 0
    fi

    local current_target
    current_target=$(readlink -f "${DEPLOY_CURRENT_LINK}" 2>/dev/null || true)
    [[ -n "${current_target}" ]] && basename "${current_target}"
}

resolve_rollback_release() {
    local current_release_id="$1"

    if [[ -n "${ROLLBACK_TARGET_SHA}" ]]; then
        local matches=()
        mapfile -t matches < <(
            find "${DEPLOY_RELEASES_DIR}" -mindepth 1 -maxdepth 1 -type d \
                -name "${ROLLBACK_TARGET_SHA}*" -printf '%f\n' 2>/dev/null | sort
        )

        if [[ ${#matches[@]} -eq 0 ]]; then
            log ERROR "Rollback target not found under ${DEPLOY_RELEASES_DIR}: ${ROLLBACK_TARGET_SHA}"
            exit 1
        fi
        if [[ ${#matches[@]} -gt 1 ]]; then
            log ERROR "Rollback target ${ROLLBACK_TARGET_SHA} is ambiguous: ${matches[*]}"
            exit 1
        fi
        echo "${matches[0]}"
        return 0
    fi

    local candidates=()
    mapfile -t candidates < <(
        find "${DEPLOY_RELEASES_DIR}" -mindepth 1 -maxdepth 1 -type d ! -name '.*' \
            -printf '%T@ %f\n' 2>/dev/null | sort -rn | awk '{print $2}'
    )

    local candidate
    for candidate in "${candidates[@]}"; do
        if [[ -n "${candidate}" ]] && [[ "${candidate}" != "${current_release_id}" ]]; then
            echo "${candidate}"
            return 0
        fi
    done

    log ERROR "No previous retained release found under ${DEPLOY_RELEASES_DIR}"
    exit 1
}

release_meta_value() {
    local release_dir="$1"
    local key="$2"
    local meta_file="${release_dir}/.deploy/meta.json"

    [[ -f "${meta_file}" ]] || return 0
    sed -n "s/.*\"${key}\"[[:space:]]*:[[:space:]]*\"\([^\"]*\)\".*/\1/p" "${meta_file}" | head -1
}

rollback_deploy() {
    log INFO "Mode: rollback (site=${SITE_NAME})"

    check_ssl_certs

    [[ -d "${DEPLOY_RELEASES_DIR}" ]] || {
        log ERROR "Release directory not found: ${DEPLOY_RELEASES_DIR}"
        exit 1
    }

    validate_env_file
    validate_staging_env_contract

    local current_release_id
    current_release_id="$(current_release_id)"
    if [[ -z "${current_release_id}" ]]; then
        log ERROR "No active release symlink found at ${DEPLOY_CURRENT_LINK}"
        exit 1
    fi

    local target_release_id
    target_release_id="$(resolve_rollback_release "${current_release_id}")"
    if [[ "${target_release_id}" == "${current_release_id}" ]]; then
        # Re-running a fleet rollback with an explicit SHA must leave already-rolled-back hosts alone.
        log INFO "Rollback target is already active: ${target_release_id}; verifying health only."
        health_check
        return 0
    fi

    RELEASE_ID="${target_release_id}"
    RELEASE_DIR="${DEPLOY_RELEASES_DIR}/${RELEASE_ID}"
    ROLLBACK_PREV_SHA="${current_release_id}"

    [[ -d "${RELEASE_DIR}" ]] || {
        log ERROR "Rollback release directory missing: ${RELEASE_DIR}"
        exit 1
    }
    [[ -f "${RELEASE_DIR}/.deploy/${NGINX_CONF_TEMPLATE}" ]] || {
        log ERROR "Rollback release is missing nginx template: ${RELEASE_DIR}/.deploy/${NGINX_CONF_TEMPLATE}"
        exit 1
    }
    validate_static_release_layout "${RELEASE_DIR}" || exit 1

    RELEASE_SHA="$(release_meta_value "${RELEASE_DIR}" sha)"
    if [[ -z "${RELEASE_SHA}" ]]; then
        log ERROR "Rollback release metadata is missing source SHA: ${RELEASE_DIR}/.deploy/meta.json"
        exit 1
    fi

    log INFO "Rollback target: ${current_release_id} -> ${RELEASE_ID} (source sha=${RELEASE_SHA})"

    local target_image
    target_image="$(release_meta_value "${RELEASE_DIR}" image)"
    if [[ -n "${target_image}" ]]; then
        if [[ "${target_image}" != *@sha256:* ]]; then
            log ERROR "Rollback image must be an immutable digest ref, got: ${target_image}"
            exit 1
        fi
        if ! command -v docker &>/dev/null; then
            log ERROR "Docker is required to roll back image release ${RELEASE_ID}"
            exit 1
        fi
        if ! docker info &>/dev/null; then
            log ERROR "Docker daemon is not reachable"
            exit 1
        fi
        detect_docker_host_architecture

        DOCKER_IMAGE="${target_image}"
        log INFO "Pulling rollback image: ${DOCKER_IMAGE}"
        docker pull "${DOCKER_IMAGE}" 2>&1 | tee -a "${LOG_FILE}"
        verify_pulled_image_architecture
        validate_image_memory_profile
        prepare_docker_systemd_unit
    else
        log ERROR "Artifact rollback cannot serve required Pocket TTS because its Python dependencies are not bundled. Roll back to a retained image release instead."
        exit 1
    fi

    prepare_nginx_config
    ensure_nginx_zones
    validate_staged_nginx

    backup_existing_systemd
    backup_existing_nginx

    if systemctl is-active --quiet "${SERVICE_NAME}" 2>/dev/null; then
        log DEBUG "Stopping ${SERVICE_NAME} before rollback..."
        ROLLBACK_SERVICE_STOPPED=true
        systemctl stop "${SERVICE_NAME}" 2>/dev/null || true
        sleep 2
    fi
    if command -v docker &>/dev/null; then
        docker rm -f "${DOCKER_CONTAINER_NAME}" >/dev/null 2>&1 || true
    fi
    kill_orphaned_processes

    carry_over_static_assets "${RELEASE_DIR}"
    activate_systemd_unit
    atomic_symlink_swap
    activate_nginx_config

    if ! start_service; then
        log ERROR "Rollback target did not come up healthy"
        exit 1
    fi

    clear_nginx_proxy_cache

    if ! reload_nginx; then
        log ERROR "nginx reload failed during rollback"
        exit 1
    fi

    private_tts_gateway_health_check
    tts_health_check

    update_deploy_symlink
    health_check
}

#===============================================================================
# LEGACY MODE — git pull + build on VM (safety net; NOT the production path)
#===============================================================================

check_git_status() {
    log STEP "Checking git status..."
    cd "${GIT_ROOT}"

    [[ -d ".git" ]] || { log ERROR "Not a git repo: ${GIT_ROOT}"; exit 1; }

    if ! git diff-index --quiet HEAD -- 2>/dev/null; then
        if [[ "${FORCE_DEPLOY}" == "true" ]]; then
            log WARN "Uncommitted changes (--force set, continuing)"
        else
            log ERROR "Uncommitted changes — commit/stash or use --force"
            git status --short
            exit 1
        fi
    fi

    local branch
    branch=$(git branch --show-current)
    if [[ "${branch}" != "${GIT_BRANCH}" ]]; then
        log WARN "On branch ${branch}, switching to ${GIT_BRANCH}..."
        git checkout "${GIT_BRANCH}"
    fi

    log SUCCESS "Git status OK (branch: ${GIT_BRANCH})"
}

git_pull() {
    if [[ "${SKIP_GIT}" == "true" ]]; then
        log WARN "Skipping git pull (--skip-git)"
        return 0
    fi

    log STEP "Pulling latest code..."
    cd "${GIT_ROOT}"

    git fetch "${GIT_REMOTE}" "${GIT_BRANCH}" 2>&1 | tee -a "${LOG_FILE}" \
        || { log ERROR "git fetch failed"; exit 1; }

    local local_hash remote_hash
    local_hash=$(git rev-parse HEAD)
    remote_hash=$(git rev-parse "${GIT_REMOTE}/${GIT_BRANCH}")

    if [[ "${local_hash}" == "${remote_hash}" ]]; then
        log INFO "Already up to date"
    else
        git pull "${GIT_REMOTE}" "${GIT_BRANCH}" 2>&1 | tee -a "${LOG_FILE}" \
            || { log ERROR "git pull failed"; exit 1; }
        log SUCCESS "Updated to $(git rev-parse --short HEAD)"
    fi
}

cleanup_git_changes() {
    cd "${GIT_ROOT}"
    git checkout -- "${PROJECT_ROOT}/package.json" "${PROJECT_ROOT}/package-lock.json" 2>/dev/null || true
}

install_dependencies() {
    if [[ "${SKIP_DEPS}" == "true" ]] || [[ "${SKIP_BUILD}" == "true" ]]; then
        log WARN "Skipping dependency install"
        return 0
    fi
    log STEP "Installing dependencies (nice ${BUILD_NICE})..."
    cd "${PROJECT_ROOT}"
    nice -n "${BUILD_NICE}" ionice -c "${BUILD_IONICE_CLASS}" \
        npm ci --loglevel=warn 2>&1 | tee -a "${LOG_FILE}" \
        || { log ERROR "npm ci failed"; exit 1; }
    log SUCCESS "Dependencies installed"
}

build_project() {
    if [[ "${SKIP_BUILD}" == "true" ]]; then
        log WARN "Skipping build (--skip-build)"
        return 0
    fi
    log STEP "Building Next.js (standalone mode)..."
    cd "${PROJECT_ROOT}"
    export NODE_ENV="production"
    export NEXT_BUILD_ID
    NEXT_BUILD_ID="$(git -C "${GIT_ROOT}" rev-parse HEAD 2>/dev/null || echo "local-build")"
    rm -rf "${PROJECT_ROOT}/.next/cache" 2>/dev/null || true
    if ! timeout "${NPM_BUILD_TIMEOUT}" \
            nice -n "${BUILD_NICE}" ionice -c "${BUILD_IONICE_CLASS}" \
            env NODE_OPTIONS="--max-old-space-size=${BUILD_HEAP_MB}" \
            npm run build 2>&1 | tee -a "${LOG_FILE}"; then
        log ERROR "Build failed"
        exit 1
    fi
    [[ -f "${LEGACY_STANDALONE_DIR}/server.js" ]] \
        || { log ERROR "Standalone output not found"; exit 1; }
    log SUCCESS "Build complete"
}

prepare_legacy_standalone() {
    if [[ "${SKIP_BUILD}" == "true" ]]; then return 0; fi
    log STEP "Preparing standalone bundle (legacy mode)..."
    if [[ -d "${PROJECT_ROOT}/.next/static" ]]; then
        mkdir -p "${LEGACY_STANDALONE_DIR}/.next"
        rm -rf "${LEGACY_STANDALONE_DIR}/.next/static"
        cp -r "${PROJECT_ROOT}/.next/static" "${LEGACY_STANDALONE_DIR}/.next/static"
    fi
    if [[ -d "${PROJECT_ROOT}/public" ]]; then
        rm -rf "${LEGACY_STANDALONE_DIR}/public"
        cp -r "${PROJECT_ROOT}/public" "${LEGACY_STANDALONE_DIR}/public"
    fi
    if [[ -f "${LEGACY_ENV_FILE}" ]]; then
        cp "${LEGACY_ENV_FILE}" "${LEGACY_STANDALONE_DIR}/.env.local"
    fi
    chown -R "${SERVICE_USER}:${SERVICE_USER}" "${PROJECT_ROOT}/.next"
    local dir="${LEGACY_STANDALONE_DIR}"
    while [[ "${dir}" != "/" ]]; do
        chmod o+x "${dir}" 2>/dev/null || true
        dir="$(dirname "${dir}")"
    done
    chmod -R o+rX "${LEGACY_STANDALONE_DIR}/.next/static" 2>/dev/null || true
    chmod -R o+rX "${LEGACY_STANDALONE_DIR}/public" 2>/dev/null || true
    log SUCCESS "Legacy standalone prepared"
}

ensure_legacy_systemd() {
    log STEP "Writing legacy systemd unit (points at ${LEGACY_STANDALONE_DIR})..."
    local tts_environment="Environment=TTS_NODE_MODE=remote"
    local tts_hardening="ReadWritePaths=${PROJECT_ROOT}"
    if [[ "${TTS_NODE_MODE}" == "local" ]]; then
        ensure_tts_cache_dir
        chown "${SERVICE_USER}:${SERVICE_USER}" "${TTS_CACHE_DIR}" 2>/dev/null || true
        tts_environment="Environment=TTS_NODE_MODE=local
Environment=LOCAL_TTS_CACHE_DIR=${TTS_CACHE_DIR}
Environment=LOCAL_TTS_REFERENCE_PATH=${LEGACY_TTS_REFERENCE_PATH}
Environment=LOCAL_TTS_VOICE_STATE_PATH=${TTS_VOICE_STATE_PATH}
Environment=LOCAL_TTS_INTRA_OP_THREADS=1
Environment=LOCAL_TTS_INTER_OP_THREADS=1
Environment=OMP_NUM_THREADS=1
Environment=MKL_NUM_THREADS=1
Environment=HF_HUB_CACHE=${TTS_CACHE_DIR}"
        tts_hardening="CacheDirectory=${SERVICE_NAME}/pocket-tts
ReadWritePaths=${PROJECT_ROOT} ${TTS_CACHE_DIR}"
    fi
    local node_bin
    node_bin=$(command -v node)
    cat > "${SYSTEMD_UNIT}" << UNIT
[Unit]
Description=Next.js — ${DOMAIN}
After=network.target
Wants=network.target

[Service]
Type=simple
User=${SERVICE_USER}
WorkingDirectory=${LEGACY_STANDALONE_DIR}
${tts_environment}
EnvironmentFile=-${LEGACY_STANDALONE_DIR}/.env.local
Environment=NODE_ENV=production
Environment=PORT=${NEXTJS_PORT}
Environment=HOSTNAME=0.0.0.0
Environment=NODE_OPTIONS="--max-old-space-size=${NODE_HEAP_MB}"
ExecStart=${node_bin} server.js
Restart=on-failure
RestartSec=5
TimeoutStartSec=60
TimeoutStopSec=15
MemoryHigh=${MEMORY_HIGH_MB}M
MemoryMax=${MEMORY_MAX_MB}M
CPUQuota=${CPU_QUOTA_PERCENT}%
OOMScoreAdjust=500
Nice=${SERVICE_NICE}
IOSchedulingClass=best-effort
IOSchedulingPriority=4
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=read-only
${tts_hardening}
PrivateTmp=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectControlGroups=true
RestrictRealtime=true
RestrictSUIDSGID=true
StandardOutput=journal
StandardError=journal
SyslogIdentifier=${SERVICE_NAME}
LogRateLimitIntervalSec=30
LogRateLimitBurst=100
KillMode=control-group

[Install]
WantedBy=multi-user.target
UNIT
    systemctl daemon-reload
    systemctl enable "${SERVICE_NAME}" &>/dev/null
}

deploy_legacy_nginx() {
    if [[ "${SKIP_NGINX}" == "true" ]]; then
        log WARN "Skipping nginx (--skip-nginx)"
        return 0
    fi
    acquire_host_ops_lock || return 1
    log STEP "Deploying nginx config (legacy)..."
    if [[ -f "${NGINX_ACTIVE_CONF}" ]]; then
        ROLLBACK_NGINX_BACKUP="${BACKUP_DIR}/${SERVICE_NAME}.backup.$(date +%Y%m%d-%H%M%S)"
        cp "${NGINX_ACTIVE_CONF}" "${ROLLBACK_NGINX_BACKUP}"
        chmod 600 "${ROLLBACK_NGINX_BACKUP}"
        chown root:root "${ROLLBACK_NGINX_BACKUP}"
    fi
    local tmpl="${PROJECT_ROOT}/${NGINX_CONF_TEMPLATE}"
    render_nginx_template "${tmpl}" "${NGINX_ACTIVE_CONF}" "${LEGACY_STANDALONE_DIR}"
    chmod 600 "${NGINX_ACTIVE_CONF}"
    chown root:root "${NGINX_ACTIVE_CONF}"
    local symlink="${NGINX_SITES_ENABLED}/${SERVICE_NAME}"
    [[ -L "${symlink}" ]] || ln -sf "${NGINX_ACTIVE_CONF}" "${symlink}"
    mkdir -p "/var/cache/nginx/${SERVICE_NAME}"
    chown www-data:www-data "/var/cache/nginx/${SERVICE_NAME}"
    if ! nginx -t &>/dev/null; then
        log ERROR "nginx -t failed"
        exit 1
    fi
    systemctl reload nginx
    release_host_ops_lock
}

legacy_deploy() {
    log INFO "Mode: legacy (build on VM — emergency recovery path)"
    log WARN "Legacy mode is for emergency recovery only. Normal deploys use artifact mode."

    check_ssl_certs
    if [[ "${SKIP_GIT}" != "true" ]]; then check_git_status; fi
    kill_orphaned_processes
    git_pull
    install_dependencies
    build_project
    prepare_legacy_standalone
    validate_static_release_layout "${LEGACY_STANDALONE_DIR}" || exit 1
    cleanup_git_changes
    ensure_legacy_systemd

    systemctl stop "${SERVICE_NAME}" 2>/dev/null || true
    systemctl start "${SERVICE_NAME}"
    local i=0
    while [[ $i -lt ${HEALTH_CHECK_RETRIES} ]]; do
        if curl -sf -o /dev/null --max-time 2 "http://127.0.0.1:${NEXTJS_PORT}/" 2>/dev/null; then
            log SUCCESS "Service up (${i}s)"
            break
        fi
        i=$((i + 1))
        sleep 1
    done
    [[ $i -ge ${HEALTH_CHECK_RETRIES} ]] && { log ERROR "Service failed to start"; exit 1; }

    deploy_legacy_nginx
    private_tts_gateway_health_check
    tts_health_check
    health_check
}

#===============================================================================
# HEALTH CHECK (shared)
#===============================================================================

health_check() {
    log STEP "Running health checks..."

    local passed=0
    local total=0

    total=$((total + 1))
    systemctl is-active --quiet nginx && { log DEBUG "✓ Nginx"; passed=$((passed + 1)); } \
        || log ERROR "✗ Nginx not running"

    total=$((total + 1))
    systemctl is-active --quiet "${SERVICE_NAME}" && { log DEBUG "✓ ${SERVICE_NAME}"; passed=$((passed + 1)); } \
        || log ERROR "✗ ${SERVICE_NAME} not running"

    total=$((total + 1))
    ss -tlnp | grep -q ":${NEXTJS_PORT} " && { log DEBUG "✓ Port ${NEXTJS_PORT}"; passed=$((passed + 1)); } \
        || log ERROR "✗ Port ${NEXTJS_PORT} not listening"

    total=$((total + 1))
    local homepage_code
    homepage_code=$(curl -sS -o /dev/null -w "%{http_code}" --max-time 5 \
        "http://127.0.0.1:${NEXTJS_PORT}/" 2>/dev/null || echo "000")
    if [[ "${homepage_code}" == "200" ]]; then
        log DEBUG "✓ Homepage: ${homepage_code}"; passed=$((passed + 1))
    else
        log ERROR "✗ Homepage: ${homepage_code}"
    fi

    total=$((total + 1))
    local http_code
    http_code=$(curl -sk -o /dev/null -w "%{http_code}" --max-time 5 \
        "https://127.0.0.1/" -H "Host: ${DOMAIN}" 2>/dev/null || echo "000")
    if [[ "${http_code}" =~ ^(200|301|302)$ ]]; then
        log DEBUG "✓ HTTPS: ${http_code}"; passed=$((passed + 1))
    else
        log ERROR "✗ HTTPS: ${http_code}"
    fi

    total=$((total + 1))
    local chat_code
    # No -f: an allowed 429 must stay "429", and transport failures already print 000.
    chat_code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 20 \
        -X POST -H "Content-Type: application/json" \
        -H "Origin: https://${DOMAIN}" \
        -H "Sec-Fetch-Site: same-origin" \
        -d '{"messages":[{"role":"user","content":"health check"}]}' \
        "http://127.0.0.1:${NEXTJS_PORT}/chat/respond" 2>/dev/null) || true
    chat_code="${chat_code:-000}"
    if [[ "${chat_code}" == "200" ]] || [[ "${chat_code}" == "429" ]]; then
        log DEBUG "✓ Chat API: ${chat_code}"; passed=$((passed + 1))
    else
        log ERROR "✗ Chat API: ${chat_code}"
    fi

    local resource_check
    local resource_path
    local expected_type
    local resource_headers
    local resource_code
    local resource_type
    # Atomic release modes can restore the previous symlink if a public asset
    # fails through nginx. Legacy mode mutates its standalone directory in
    # place, so it is guarded by validate_static_release_layout before restart.
    if [[ "${MODE}" != "legacy" ]]; then
        for resource_check in \
            "/resources/aboutPhoto.webp|image/webp" \
            "/resources/video/jarvis-voice-agent.mp4|video/mp4" \
            "/resources/resume.pdf|application/pdf"; do
            resource_path="${resource_check%%|*}"
            expected_type="${resource_check##*|}"
            total=$((total + 1))

            resource_headers=$(mktemp "/tmp/${SERVICE_NAME}-resource-health.XXXXXX")
            resource_code=$(curl -sk -D "${resource_headers}" -o /dev/null -w "%{http_code}" \
                --max-time 10 -H "Range: bytes=0-0" \
                --resolve "${DOMAIN}:443:127.0.0.1" \
                "https://${DOMAIN}${resource_path}" 2>/dev/null || echo "000")
            resource_type=$(awk -F': *' 'tolower($1) == "content-type" { value=tolower($2); sub(/\r$/, "", value); print value; exit }' "${resource_headers}")
            rm -f "${resource_headers}"

            if [[ "${resource_code}" == "206" ]] && [[ "${resource_type}" == "${expected_type}"* ]]; then
                log DEBUG "✓ Resource ${resource_path}: ${resource_code} ${resource_type}"
                passed=$((passed + 1))
            else
                log ERROR "✗ Resource ${resource_path}: HTTP ${resource_code}, Content-Type ${resource_type:-missing}"
            fi
        done
    fi

    if [[ ${passed} -eq ${total} ]]; then
        log SUCCESS "All health checks passed (${passed}/${total})"
    else
        log ERROR "Health checks failed: ${passed}/${total}"
        return 1
    fi
}

#===============================================================================
# SUMMARY
#===============================================================================

print_summary() {
    log_separator
    log SUCCESS "DEPLOYMENT COMPLETED SUCCESSFULLY"
    log_separator
    echo ""
    echo -e "${WHITE}Summary:${NC}"
    echo -e "  ${CYAN}•${NC} Mode:      ${MODE}"
    echo -e "  ${CYAN}•${NC} Site:      ${SERVICE_NAME}"
    echo -e "  ${CYAN}•${NC} Domain:    ${DOMAIN}"
    if [[ "${MODE}" == "artifact" ]]; then
        echo -e "  ${CYAN}•${NC} SHA:       ${RELEASE_SHA}"
        echo -e "  ${CYAN}•${NC} Current:   ${DEPLOY_CURRENT_LINK} → $(readlink ${DEPLOY_CURRENT_LINK} 2>/dev/null || echo '?')"
        echo -e "  ${CYAN}•${NC} Releases:  $(find ${DEPLOY_RELEASES_DIR} -mindepth 1 -maxdepth 1 -type d | wc -l) on disk"
    elif [[ "${MODE}" == "image" ]] || [[ "${MODE}" == "rollback" ]]; then
        echo -e "  ${CYAN}•${NC} SHA:       ${RELEASE_SHA}"
        if [[ -n "${DOCKER_IMAGE}" ]]; then
            echo -e "  ${CYAN}•${NC} Image:     ${DOCKER_IMAGE}"
        fi
        echo -e "  ${CYAN}•${NC} Container: ${DOCKER_CONTAINER_NAME}"
        echo -e "  ${CYAN}•${NC} Current:   ${DEPLOY_CURRENT_LINK} → $(readlink ${DEPLOY_CURRENT_LINK} 2>/dev/null || echo '?')"
        echo -e "  ${CYAN}•${NC} Releases:  $(find ${DEPLOY_RELEASES_DIR} -mindepth 1 -maxdepth 1 -type d | wc -l) on disk"
    fi
    echo -e "  ${CYAN}•${NC} Service:   ${SERVICE_NAME}.service (port ${NEXTJS_PORT}, heap=${NODE_HEAP_MB}MB)"
    echo -e "  ${CYAN}•${NC} Log:       ${LOG_FILE}"
    echo ""
    echo -e "${GREEN}Live at: https://${DOMAIN}${NC}"
    echo ""
}

#===============================================================================
# MAIN
#===============================================================================

main() {
    DEPLOYMENT_START_TIME=$(date +%s)

    parse_arguments "$@"
    validate_runtime_profile

    setup_directories

    # Mutex — prevent overlapping deploys on the same VM
    exec 9>"${DEPLOY_LOCK_FILE}"
    if ! flock -n 9; then
        log ERROR "Another deploy is in progress (lock: ${DEPLOY_LOCK_FILE})"
        exit 1
    fi

    trap cleanup EXIT

    log_separator
    log INFO "Starting ${MODE} deployment: site=${SITE_NAME} at $(date)"
    [[ -n "${RELEASE_SHA}" ]] && log INFO "SHA: ${RELEASE_SHA}"
    log INFO "Config: ${SITE_CONF}"
    log INFO "Log: ${LOG_FILE}"
    log_separator

    # Shared preflight
    check_root
    validate_site_contract
    check_dependencies
    check_cloudflare_origin_policy
    check_disk_space
    cleanup_old_artifacts

    # Mode dispatch
    if [[ "${MODE}" == "artifact" ]]; then
        artifact_deploy
    elif [[ "${MODE}" == "image" ]]; then
        image_deploy
    elif [[ "${MODE}" == "rollback" ]]; then
        rollback_deploy
    else
        legacy_deploy
    fi

    print_summary
}

main "$@"

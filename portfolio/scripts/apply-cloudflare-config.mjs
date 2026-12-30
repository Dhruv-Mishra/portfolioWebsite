#!/usr/bin/env node
// Declarative, idempotent Cloudflare Free-tier zone optimizer & Cache Rule manager.
// Reads portfolio/scripts/cloudflare-zone.json and diffs/applies zone settings,
// Smart Tiered Cache, cache rules and response header rules without external dependencies.
//
// Usage:
//   node portfolio/scripts/apply-cloudflare-config.mjs --token-file ~/.cf-temp-token
//   node portfolio/scripts/apply-cloudflare-config.mjs --token-file ~/.cf-temp-token --apply
//   CLOUDFLARE_API_TOKEN=... node portfolio/scripts/apply-cloudflare-config.mjs --apply
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_SPEC_PATH = path.join(__dirname, 'cloudflare-zone.json');
const API_BASE = 'https://api.cloudflare.com/client/v4';

const { values: opts } = parseArgs({
  options: {
    apply: { type: 'boolean', default: false },
    config: { type: 'string', default: DEFAULT_SPEC_PATH },
    'token-file': { type: 'string' },
    'zone-id': { type: 'string' },
  },
});

function loadToken() {
  if (opts['token-file']) {
    const raw = readFileSync(opts['token-file'], 'utf8').trim();
    if (!raw) throw new Error(`Token file is empty: ${opts['token-file']}`);
    return raw;
  }
  const envToken = process.env.CLOUDFLARE_API_TOKEN?.trim();
  if (!envToken) {
    throw new Error('Provide --token-file <path> or set CLOUDFLARE_API_TOKEN.');
  }
  return envToken;
}

async function cfRequest(token, method, endpoint, body) {
  const response = await fetch(`${API_BASE}${endpoint}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.success) {
    const detail = payload?.errors?.map((e) => `${e.code}: ${e.message}`).join('; ') || `HTTP ${response.status}`;
    const err = new Error(`Cloudflare API ${method} ${endpoint} failed: ${detail}`);
    err.status = response.status;
    throw err;
  }
  return payload.result;
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stableJson(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function normalizeRule(rule) {
  return {
    ref: rule.ref,
    description: rule.description,
    enabled: Boolean(rule.enabled),
    expression: rule.expression,
    action: rule.action,
    action_parameters: rule.action_parameters,
  };
}

async function main() {
  const token = loadToken();
  const spec = JSON.parse(readFileSync(opts.config, 'utf8'));
  const apply = Boolean(opts.apply);

  const zoneId = opts['zone-id']?.trim()
    || process.env.CLOUDFLARE_ZONE_ID?.trim()
    || (await cfRequest(token, 'GET', `/zones?name=${encodeURIComponent(spec.zoneName)}`))[0]?.id;
  if (!zoneId) {
    throw new Error(`Unable to resolve zone ID for ${spec.zoneName}`);
  }

  console.log(`Zone: ${spec.zoneName} (${zoneId}) | Mode: ${apply ? 'APPLY' : 'DRY-RUN'}`);
  let changes = 0;

  // 1. Zone settings
  console.log('\n[Zone Settings]');
  const desiredSettings = spec.settings ?? {};
  for (const [id, desired] of Object.entries(desiredSettings)) {
    let current;
    try {
      current = await cfRequest(token, 'GET', `/zones/${zoneId}/settings/${id}`);
    } catch (err) {
      console.log(`  ! ${id}: skipped (${err.message})`);
      continue;
    }
    const currentValue = current.value;
    if (stableJson(currentValue) === stableJson(desired)) {
      console.log(`  = ${id}: ${JSON.stringify(currentValue)}`);
      continue;
    }
    if (current.editable === false) {
      console.log(`  ! ${id}: ${JSON.stringify(currentValue)} -> ${JSON.stringify(desired)} (not editable on current plan)`);
      continue;
    }
    changes += 1;
    if (apply) {
      await cfRequest(token, 'PATCH', `/zones/${zoneId}/settings/${id}`, { value: desired });
      console.log(`  ✓ ${id}: ${JSON.stringify(currentValue)} -> ${JSON.stringify(desired)}`);
    } else {
      console.log(`  ~ ${id}: ${JSON.stringify(currentValue)} -> ${JSON.stringify(desired)}`);
    }
  }

  // 2. Smart Tiered Cache (free on all Cloudflare plans)
  if (spec.tieredCache?.smartTopology) {
    console.log('\n[Tiered Cache]');
    const desired = spec.tieredCache.smartTopology;
    try {
      const current = await cfRequest(token, 'GET', `/zones/${zoneId}/cache/tiered_cache_smart_topology_enable`);
      if (current.value === desired) {
        console.log(`  = smart_topology: ${desired}`);
      } else {
        changes += 1;
        if (apply) {
          await cfRequest(token, 'PATCH', `/zones/${zoneId}/cache/tiered_cache_smart_topology_enable`, { value: desired });
          console.log(`  ✓ smart_topology: ${current.value} -> ${desired}`);
        } else {
          console.log(`  ~ smart_topology: ${current.value} -> ${desired}`);
        }
      }
    } catch (err) {
      console.log(`  ! smart_topology: skipped (${err.message})`);
    }
  }

  // 3. Rule phases this spec owns outright, in exact order (cache bypass stays last)
  for (const { title, phase, description, rules } of [
    { title: 'Cache Rules', phase: 'http_request_cache_settings', description: 'Zone cache rules', rules: spec.cacheRules },
    { title: 'Response Header Rules', phase: 'http_response_headers_transform', description: 'Zone response header rules', rules: spec.responseHeaderRules },
  ]) {
    if (!Array.isArray(rules) || rules.length === 0) continue;
    console.log(`\n[${title}]`);
    const endpoint = `/zones/${zoneId}/rulesets/phases/${phase}/entrypoint`;
    let existingRules = [];
    try {
      const entrypoint = await cfRequest(token, 'GET', endpoint);
      existingRules = Array.isArray(entrypoint.rules) ? entrypoint.rules : [];
    } catch (err) {
      if (err.status !== 404) throw err;
    }

    const desiredManaged = rules.map(normalizeRule);
    if (stableJson(existingRules.map(normalizeRule)) === stableJson(desiredManaged)) {
      for (const r of desiredManaged) console.log(`  = ${r.ref}: up to date`);
      continue;
    }
    changes += 1;
    for (const r of desiredManaged) {
      console.log(`  ${apply ? '✓' : '~'} ${r.ref}: ${r.description}`);
    }
    if (apply) {
      const nextRules = desiredManaged.map((desired) => {
        const prev = existingRules.find((r) => r.ref === desired.ref || r.description === desired.description);
        return { ...(prev?.id ? { id: prev.id } : {}), ...desired };
      });
      await cfRequest(token, 'PUT', endpoint, { description, rules: nextRules });
    }
  }

  // 4. Managed Custom Firewall Rule updates (patches matched rules in-place, preserving all others)
  if (Array.isArray(spec.firewallCustomRules) && spec.firewallCustomRules.length > 0) {
    console.log('\n[Custom Firewall Rules]');
    let existingRules = [];
    try {
      const entrypoint = await cfRequest(
        token,
        'GET',
        `/zones/${zoneId}/rulesets/phases/http_request_firewall_custom/entrypoint`,
      );
      existingRules = Array.isArray(entrypoint.rules) ? entrypoint.rules : [];
    } catch (err) {
      if (err.status !== 404) throw err;
    }

    let fwChanged = false;
    const nextRules = existingRules.map((rule) => {
      const target = spec.firewallCustomRules.find(
        (desired) => rule.description === (desired.matchDescription ?? desired.description),
      );
      if (!target) {
        return {
          ...(rule.id ? { id: rule.id } : {}),
          ...(rule.ref ? { ref: rule.ref } : {}),
          description: rule.description,
          enabled: rule.enabled,
          expression: rule.expression,
          action: rule.action,
          ...(rule.action_parameters ? { action_parameters: rule.action_parameters } : {}),
          ...(rule.logging ? { logging: rule.logging } : {}),
        };
      }
      const same = rule.description === target.description
        && Boolean(rule.enabled) === Boolean(target.enabled)
        && rule.action === target.action
        && rule.expression.replace(/\s+/g, ' ').trim() === target.expression.replace(/\s+/g, ' ').trim();
      if (same) {
        console.log(`  = ${target.description}: up to date`);
        return {
          ...(rule.id ? { id: rule.id } : {}),
          ...(rule.ref ? { ref: rule.ref } : {}),
          description: rule.description,
          enabled: rule.enabled,
          expression: rule.expression,
          action: rule.action,
          ...(rule.action_parameters ? { action_parameters: rule.action_parameters } : {}),
          ...(rule.logging ? { logging: rule.logging } : {}),
        };
      }
      fwChanged = true;
      console.log(`  ${apply ? '✓' : '~'} ${target.description}`);
      return {
        ...(rule.id ? { id: rule.id } : {}),
        ...(rule.ref ? { ref: rule.ref } : {}),
        description: target.description,
        enabled: Boolean(target.enabled),
        expression: target.expression,
        action: target.action,
        ...(rule.action_parameters ? { action_parameters: rule.action_parameters } : {}),
        ...(rule.logging ? { logging: rule.logging } : {}),
      };
    });

    if (fwChanged) {
      changes += 1;
      if (apply) {
        await cfRequest(
          token,
          'PUT',
          `/zones/${zoneId}/rulesets/phases/http_request_firewall_custom/entrypoint`,
          {
            description: 'Zone custom firewall rules',
            rules: nextRules,
          },
        );
      }
    }
  }

  // 5. Managed Rate-Limit Rules (patches matched rules in-place, preserving all others)
  if (Array.isArray(spec.rateLimitRules) && spec.rateLimitRules.length > 0) {
    console.log('\n[Rate Limit Rules]');
    let existingRules = [];
    try {
      const entrypoint = await cfRequest(
        token,
        'GET',
        `/zones/${zoneId}/rulesets/phases/http_ratelimit/entrypoint`,
      );
      existingRules = Array.isArray(entrypoint.rules) ? entrypoint.rules : [];
    } catch (err) {
      if (err.status !== 404) throw err;
    }

    let rlChanged = false;
    const nextRules = existingRules.map((rule) => {
      const target = spec.rateLimitRules.find((desired) => {
        const names = desired.matchDescriptions ?? [desired.description];
        return names.includes(rule.description);
      });
      if (!target) {
        return {
          ...(rule.id ? { id: rule.id } : {}),
          ...(rule.ref ? { ref: rule.ref } : {}),
          description: rule.description,
          enabled: rule.enabled,
          expression: rule.expression,
          action: rule.action,
          ...(rule.ratelimit ? { ratelimit: rule.ratelimit } : {}),
        };
      }
      const same = rule.description === target.description
        && Boolean(rule.enabled) === Boolean(target.enabled)
        && rule.action === target.action
        && rule.expression.replace(/\s+/g, ' ').trim() === target.expression.replace(/\s+/g, ' ').trim()
        && stableJson(rule.ratelimit) === stableJson(target.ratelimit);
      if (same) {
        console.log(`  = ${target.description}: up to date`);
        return {
          ...(rule.id ? { id: rule.id } : {}),
          ...(rule.ref ? { ref: rule.ref } : {}),
          description: rule.description,
          enabled: rule.enabled,
          expression: rule.expression,
          action: rule.action,
          ...(rule.ratelimit ? { ratelimit: rule.ratelimit } : {}),
        };
      }
      rlChanged = true;
      console.log(`  ${apply ? '✓' : '~'} ${target.description}`);
      return {
        ...(rule.id ? { id: rule.id } : {}),
        ...(rule.ref ? { ref: rule.ref } : {}),
        description: target.description,
        enabled: Boolean(target.enabled),
        expression: target.expression,
        action: target.action,
        ratelimit: target.ratelimit,
      };
    });

    if (rlChanged) {
      changes += 1;
      if (apply) {
        await cfRequest(
          token,
          'PUT',
          `/zones/${zoneId}/rulesets/phases/http_ratelimit/entrypoint`,
          {
            description: 'Zone rate limiting rules',
            rules: nextRules,
          },
        );
      }
    }
  }

  console.log(`\nSummary: ${changes} change(s) ${apply ? 'applied' : 'planned'}.`);
  if (!apply && changes > 0) {
    console.log('Re-run with --apply to commit these changes to Cloudflare.');
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});

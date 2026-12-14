"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useDesktopOnly, useIsDesktopViewport } from "@/hooks/useMediaQuery";
import { useSitePrefs } from "@/hooks/useSitePrefs";
import { useMatrixActive, useMatrixEscaped, useSuperuserUnlocked } from "@/hooks/useStickers";

const SketchbookCursor = dynamic(() => import("@/components/SketchbookCursor"), { ssr: false });
const StickerToastListener = dynamic(() => import("@/components/StickerToastListener"), { ssr: false });
const StickerGlanceBadge = dynamic(() => import("@/components/StickerGlanceBadge"), { ssr: false });
const SuperuserToastController = dynamic(() => import("@/components/superuser/SuperuserToastController"), { ssr: false });
const MatrixNotesEntryButton = dynamic(() => import("@/components/matrix/MatrixNotesEntryButton"), { ssr: false });
const EscapeToastListener = dynamic(() => import("@/components/matrix/EscapeToastListener"), { ssr: false });
const AssetPrefetchController = dynamic(() => import("@/components/AssetPrefetchController"), { ssr: false });

export default function DeferredEnhancements() {
    const [ready, setReady] = useState(false);
    const desktop = useIsDesktopViewport();
    const finePointer = useDesktopOnly();
    const { stickerToastsEnabled } = useSitePrefs();
    const hasSuperuser = useSuperuserUnlocked();
    const hasEscaped = useMatrixEscaped();
    const matrixActive = useMatrixActive();

    useEffect(() => {
        const mount = () => setReady(true);
        if (window.requestIdleCallback) {
            const id = window.requestIdleCallback(mount, { timeout: 1000 });
            return () => window.cancelIdleCallback(id);
        }
        const timer = window.setTimeout(mount, 180);
        return () => window.clearTimeout(timer);
    }, []);

    if (!ready) return null;

    return (
        <>
            {desktop && finePointer ? <SketchbookCursor /> : null}
            {stickerToastsEnabled ? <StickerToastListener /> : null}
            {hasEscaped || matrixActive ? <EscapeToastListener /> : null}
            {desktop ? <StickerGlanceBadge /> : null}
            {hasSuperuser ? <SuperuserToastController /> : null}
            {hasEscaped ? <MatrixNotesEntryButton /> : null}
            {hasSuperuser ? <AssetPrefetchController /> : null}
        </>
    );
}

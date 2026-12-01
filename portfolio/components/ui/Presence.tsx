"use client";

import {
  Children,
  createContext,
  isValidElement,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';

interface PresenceContextValue {
  isPresent: boolean;
  register: (id: string) => () => void;
  markReady: (id: string) => void;
}

const PresenceContext = createContext<PresenceContextValue | null>(null);
const NOOP = () => {};

/**
 * Returns `[isPresent, safeToRemove]` for a descendant of `<Presence>`.
 * When the parent removes this child, `isPresent` flips to `false` so the child
 * can run an exit animation (CSS or WAAPI) and invoke `safeToRemove()` when done.
 */
export function usePresence(): [boolean, () => void] {
  const ctx = useContext(PresenceContext);
  const id = useId();
  const register = ctx?.register;
  const markReady = ctx?.markReady;

  useEffect(() => {
    if (!register) return;
    return register(id);
  }, [register, id]);

  const safeToRemove = useCallback(() => {
    markReady?.(id);
  }, [markReady, id]);

  return ctx ? [ctx.isPresent, safeToRemove] : [true, NOOP];
}

interface PresenceChildProps {
  entryKey: string;
  isPresent: boolean;
  exitDurationMs: number;
  onRemoveKey: (key: string) => void;
  children: ReactElement;
}

function PresenceChild({
  entryKey,
  isPresent,
  exitDurationMs,
  onRemoveKey,
  children,
}: PresenceChildProps) {
  const participantsRef = useRef<Set<string>>(new Set());
  const readyRef = useRef<Set<string>>(new Set());

  const register = useCallback((id: string) => {
    participantsRef.current.add(id);
    return () => {
      participantsRef.current.delete(id);
      readyRef.current.delete(id);
    };
  }, []);

  const markReady = useCallback((id: string) => {
    readyRef.current.add(id);
    if (isPresent) return;
    const participants = participantsRef.current;
    if (participants.size === 0) return;
    for (const participantId of participants) {
      if (!readyRef.current.has(participantId)) return;
    }
    onRemoveKey(entryKey);
  }, [entryKey, isPresent, onRemoveKey]);

  useEffect(() => {
    if (isPresent) {
      readyRef.current.clear();
      return;
    }
    if (participantsRef.current.size > 0) {
      let allReady = true;
      for (const participantId of participantsRef.current) {
        if (!readyRef.current.has(participantId)) {
          allReady = false;
          break;
        }
      }
      if (allReady) {
        onRemoveKey(entryKey);
        return;
      }
    }
    const timer = setTimeout(() => onRemoveKey(entryKey), exitDurationMs);
    return () => clearTimeout(timer);
  }, [entryKey, isPresent, exitDurationMs, onRemoveKey]);

  const ctx = useMemo<PresenceContextValue>(
    () => ({ isPresent, register, markReady }),
    [isPresent, register, markReady],
  );

  return <PresenceContext.Provider value={ctx}>{children}</PresenceContext.Provider>;
}

interface IncomingChild {
  key: string;
  element: ReactElement;
}

interface PresenceEntry {
  key: string;
  element: ReactElement;
  isPresent: boolean;
}

interface PresenceState {
  entries: PresenceEntry[];
  pending: IncomingChild[] | null;
}

function getValidChildren(children: ReactNode): IncomingChild[] {
  const list: IncomingChild[] = [];
  Children.forEach(children, (child, index) => {
    if (isValidElement(child)) {
      const key = child.key != null ? String(child.key) : `__presence_${index}`;
      list.push({ key, element: child });
    }
  });
  return list;
}

function reconcileState(
  prev: PresenceState,
  incoming: IncomingChild[],
  mode: 'sync' | 'wait',
): PresenceState {
  const incomingMap = new Map(incoming.map((item) => [item.key, item.element]));
  const nextEntries: PresenceEntry[] = [];
  const seenKeys = new Set<string>();

  for (const entry of prev.entries) {
    seenKeys.add(entry.key);
    const updatedElement = incomingMap.get(entry.key);
    if (updatedElement) {
      nextEntries.push({ key: entry.key, element: updatedElement, isPresent: true });
    } else {
      nextEntries.push({ ...entry, isPresent: false });
    }
  }

  const additions = incoming.filter((item) => !seenKeys.has(item.key));
  const hasExiting = nextEntries.some((entry) => !entry.isPresent);

  if (mode === 'wait' && hasExiting && additions.length > 0) {
    return { entries: nextEntries, pending: additions };
  }

  for (const item of additions) {
    nextEntries.push({ key: item.key, element: item.element, isPresent: true });
  }

  return { entries: nextEntries, pending: null };
}

export interface PresenceProps {
  children?: ReactNode;
  mode?: 'sync' | 'wait';
  onExitComplete?: () => void;
  /** Exit duration (for CSS-only exits) and safety timeout fallback (for `usePresence` consumers). */
  exitDurationMs?: number;
}

/**
 * Lightweight mount/unmount orchestrator replacing `AnimatePresence`.
 * Keeps exiting children mounted until their `usePresence()` consumers call
 * `safeToRemove()` or `exitDurationMs` elapses, then unmounts and calls `onExitComplete`.
 */
export function Presence({
  children,
  mode = 'sync',
  onExitComplete,
  exitDurationMs = 220,
}: PresenceProps) {
  const [prevChildren, setPrevChildren] = useState<ReactNode>(children);
  const [state, setState] = useState<PresenceState>(() => ({
    entries: getValidChildren(children).map((item) => ({
      key: item.key,
      element: item.element,
      isPresent: true,
    })),
    pending: null,
  }));

  if (prevChildren !== children) {
    setPrevChildren(children);
    setState((prev) => reconcileState(prev, getValidChildren(children), mode));
  }

  const exitRemovedRef = useRef(false);
  const hasExiting = state.entries.some((entry) => !entry.isPresent);
  const notifyExitComplete = useEffectEvent(() => onExitComplete?.());

  useEffect(() => {
    if (!hasExiting && exitRemovedRef.current) {
      exitRemovedRef.current = false;
      notifyExitComplete();
    }
  }, [hasExiting]);

  const removeKey = useCallback((key: string) => {
    exitRemovedRef.current = true;
    setState((prev) => {
      const remaining = prev.entries.filter((entry) => entry.key !== key);
      const stillExiting = remaining.some((entry) => !entry.isPresent);
      if (!stillExiting && prev.pending && prev.pending.length > 0) {
        return {
          entries: [
            ...remaining,
            ...prev.pending.map((item) => ({
              key: item.key,
              element: item.element,
              isPresent: true,
            })),
          ],
          pending: null,
        };
      }
      return { entries: remaining, pending: prev.pending };
    });
  }, []);

  return (
    <>
      {state.entries.map((entry) => (
        <PresenceChild
          key={entry.key}
          entryKey={entry.key}
          isPresent={entry.isPresent}
          exitDurationMs={exitDurationMs}
          onRemoveKey={removeKey}
        >
          {entry.element}
        </PresenceChild>
      ))}
    </>
  );
}

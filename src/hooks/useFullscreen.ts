import { useCallback, useEffect, useState } from 'react';

interface WebkitDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

interface WebkitHTMLElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

interface LockableOrientation {
  lock?: (orientation: OrientationLockType) => Promise<void>;
  unlock?: () => void;
}

function readFullscreenState(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as WebkitDocument;
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
}

/**
 * Gerencia modo tela cheia e tela cheia vertical (portrait) em dispositivos móveis e desktop.
 * Fallback seguro para navegadores que não suportam bloqueio de orientação (ex.: iOS Safari).
 */
export function useFullscreen() {
  const [isFullscreen, setIsFullscreen] = useState<boolean>(readFullscreenState);
  const [verticalMode, setVerticalMode] = useState<boolean>(false);

  useEffect(() => {
    const sync = () => {
      const active = readFullscreenState();
      setIsFullscreen(active);
      if (!active) {
        setVerticalMode(false);
        try {
          (screen.orientation as LockableOrientation | undefined)?.unlock?.();
        } catch {
          // Navegador não permite desbloqueio de orientação
        }
      }
    };

    document.addEventListener('fullscreenchange', sync);
    document.addEventListener('webkitfullscreenchange', sync);
    return () => {
      document.removeEventListener('fullscreenchange', sync);
      document.removeEventListener('webkitfullscreenchange', sync);
    };
  }, []);

  const exitFullscreen = useCallback(async () => {
    const doc = document as WebkitDocument;
    try {
      if (doc.fullscreenElement && doc.exitFullscreen) {
        await doc.exitFullscreen();
      } else if (doc.webkitFullscreenElement && doc.webkitExitFullscreen) {
        await doc.webkitExitFullscreen();
      }
    } catch {
      // Sem ação
    }
    try {
      (screen.orientation as LockableOrientation | undefined)?.unlock?.();
    } catch {
      // Sem ação
    }
    setIsFullscreen(false);
    setVerticalMode(false);
  }, []);

  const enterFullscreen = useCallback(async (lockPortrait: boolean) => {
    const el = document.documentElement as WebkitHTMLElement;
    try {
      if (el.requestFullscreen) {
        await el.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions);
      } else if (el.webkitRequestFullscreen) {
        await el.webkitRequestFullscreen();
      }
      setIsFullscreen(readFullscreenState());
    } catch {
      // Em iframes ou iOS Safari a API pode falhar; ainda ativamos o layout vertical compacto
      setIsFullscreen(false);
    }

    if (lockPortrait) {
      setVerticalMode(true);
      try {
        await (screen.orientation as LockableOrientation | undefined)?.lock?.('portrait');
      } catch {
        // Sem suporte a orientação travada neste navegador
      }
    } else {
      setVerticalMode(false);
      try {
        (screen.orientation as LockableOrientation | undefined)?.unlock?.();
      } catch {
        // Sem ação
      }
    }
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (isFullscreen) {
      void exitFullscreen();
    } else {
      void enterFullscreen(false);
    }
  }, [isFullscreen, enterFullscreen, exitFullscreen]);

  const toggleVerticalFullscreen = useCallback(() => {
    if (isFullscreen && verticalMode) {
      void exitFullscreen();
    } else {
      void enterFullscreen(true);
    }
  }, [isFullscreen, verticalMode, enterFullscreen, exitFullscreen]);

  const toggleVerticalLayoutOnly = useCallback(() => {
    setVerticalMode((prev) => !prev);
  }, []);

  return {
    isFullscreen,
    verticalMode,
    toggleFullscreen,
    toggleVerticalFullscreen,
    toggleVerticalLayoutOnly,
  };
}

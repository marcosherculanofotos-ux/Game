const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

function extractIdFromUrl(candidate: string): string | null {
  const cleaned = candidate.trim().replace(/[),.;!?]+$/, '');
  if (!cleaned) return null;

  if (VIDEO_ID_RE.test(cleaned)) {
    return cleaned;
  }

  let parsed: URL;
  try {
    const withProtocol = /^https?:\/\//i.test(cleaned)
      ? cleaned
      : cleaned.startsWith('//')
        ? `https:${cleaned}`
        : `https://${cleaned}`;
    parsed = new URL(withProtocol);
  } catch {
    return null;
  }

  const host = parsed.hostname
    .toLowerCase()
    .replace(/^(www\.|m\.|music\.|gaming\.|mobile\.)/, '');

  if (host === 'youtu.be') {
    const id = parsed.pathname.split('/').filter(Boolean)[0] ?? '';
    return VIDEO_ID_RE.test(id) ? id : null;
  }

  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const vParam = parsed.searchParams.get('v') ?? parsed.searchParams.get('vi');
    if (vParam && VIDEO_ID_RE.test(vParam)) {
      return vParam;
    }

    const parts = parsed.pathname.split('/').filter(Boolean);
    if (
      parts.length >= 2 &&
      (parts[0] === 'embed' ||
        parts[0] === 'shorts' ||
        parts[0] === 'live' ||
        parts[0] === 'v' ||
        parts[0] === 'e')
    ) {
      return VIDEO_ID_RE.test(parts[1]) ? parts[1] : null;
    }

    // Alguns links de compartilhamento passam o link dentro do parâmetro u= ou next=
    const nested = parsed.searchParams.get('u') ?? parsed.searchParams.get('next');
    if (nested) {
      const nestedDecoded = decodeURIComponent(nested);
      if (nestedDecoded !== cleaned) {
        return extractIdFromUrl(nestedDecoded);
      }
    }
  }

  return null;
}

/**
 * Extrai o ID de 11 caracteres de qualquer link do YouTube, incluindo o link
 * do botão "Compartilhar" abaixo do vídeo (youtu.be/...?si=...), watch?v=,
 * shorts/, embed/, live/, music.youtube.com, m.youtube.com ou texto com o link.
 */
export function parseYouTubeVideoId(rawUrl: string): string | null {
  const input = rawUrl.trim();
  if (!input) return null;

  // 1. Tenta diretamente (ID puro ou URL limpa)
  const direct = extractIdFromUrl(input);
  if (direct) return direct;

  // 2. Se o usuário colou código <iframe> ou texto com o link no meio (ex.: compartilhar do celular)
  const urlMatch = input.match(
    /(?:https?:\/\/|\/\/)?(?:www\.|m\.|music\.|gaming\.|mobile\.)?(?:youtu\.be|youtube\.com|youtube-nocookie\.com)\/[^\s"'<>]+/i,
  );
  if (urlMatch) {
    const extracted = extractIdFromUrl(urlMatch[0]);
    if (extracted) return extracted;
  }

  // 3. Fallback via regex direta para padrões de vídeo
  const regexMatch = input.match(
    /(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:embed\/|v\/|e\/|shorts\/|live\/|watch\?(?:[^&\s]*&)*v=))([A-Za-z0-9_-]{11})/i,
  );
  if (regexMatch && VIDEO_ID_RE.test(regexMatch[1])) {
    return regexMatch[1];
  }

  return null;
}

export interface RadioTrackSlot {
  id: number;
  url: string;
  label: string;
}

const STORAGE_KEY = 'village_radio_slots_v1';
const VOLUME_KEY = 'village_radio_volume_v1';

export const DEFAULT_RADIO_SLOTS: RadioTrackSlot[] = [
  { id: 0, url: '', label: '' },
  { id: 1, url: '', label: '' },
  { id: 2, url: '', label: '' },
];

export function loadSavedRadioSlots(): RadioTrackSlot[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_RADIO_SLOTS.map((s) => ({ ...s }));
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return DEFAULT_RADIO_SLOTS.map((s) => ({ ...s }));
    return [0, 1, 2].map((idx) => {
      const item = parsed[idx] as Partial<RadioTrackSlot> | undefined;
      return {
        id: idx,
        url: typeof item?.url === 'string' ? item.url : '',
        label: typeof item?.label === 'string' ? item.label : '',
      };
    });
  } catch {
    return DEFAULT_RADIO_SLOTS.map((s) => ({ ...s }));
  }
}

export function saveRadioSlots(slots: RadioTrackSlot[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(slots));
  } catch {
    // Armazenamento indisponível
  }
}

export function loadSavedRadioVolume(): number {
  try {
    const raw = window.localStorage.getItem(VOLUME_KEY);
    const num = raw === null ? 65 : Number(raw);
    if (!Number.isFinite(num)) return 65;
    return Math.max(0, Math.min(100, Math.round(num)));
  } catch {
    return 65;
  }
}

export function saveRadioVolume(volume: number): void {
  try {
    window.localStorage.setItem(VOLUME_KEY, String(Math.max(0, Math.min(100, Math.round(volume)))));
  } catch {
    // Sem ação
  }
}

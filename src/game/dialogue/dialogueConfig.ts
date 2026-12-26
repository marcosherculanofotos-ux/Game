import type { CharacterId } from '../types';

export interface CharacterVisualMeta {
  name: string;
  avatar: string;
  bubbleBg: string;
  bubbleBorder: string;
  nameColor: string;
  badgeBg: string;
  avatarBg: string;
}

export const DIALOGUE_VISUALS: Record<CharacterId, CharacterVisualMeta> = {
  marcos: {
    name: 'Marcos',
    avatar: '/assets/aistudio/idle_poses_01_04f2f7eb.png',
    bubbleBg: 'bg-[#F0F5FA]/94',
    bubbleBorder: 'border-[#2B3A4D]/30',
    nameColor: 'text-[#1E3A5F]',
    badgeBg: 'bg-[#2B3A4D] text-white',
    avatarBg: 'bg-[#DCE8F5] border-[#2B3A4D]/30',
  },
  noy: {
    name: 'Noy',
    avatar: '/assets/aistudio/clara/idle_down.png',
    bubbleBg: 'bg-[#FDF2F6]/94',
    bubbleBorder: 'border-[#9B4D6A]/32',
    nameColor: 'text-[#831843]',
    badgeBg: 'bg-[#9B4D6A] text-white',
    avatarBg: 'bg-[#F7DDE7] border-[#9B4D6A]/30',
  },
};

export const MAX_ACTIVE_BUBBLES = 4;
export const BUBBLE_LIFETIME_MS = 5600;

export const SAMPLE_DIALOGUES: Record<CharacterId, readonly string[]> = {
  marcos: [
    'Olha o gatinho dormindo ali na varanda, que preguiça boa!',
    'Vou dar uma passada na horta para ver se as cenouras cresceram.',
    'O mar está calmo hoje, quer dar um pulo no píer para pescar?',
    'Acho que vou assoviar para o cachorrinho vir com a gente.',
    'Separei uns buquês bonitos na caixa perto da horta!',
    'Que tal sentar um pouco na mesa de chá debaixo da árvore?',
  ],
  noy: [
    'Ele nem abriu os olhos, vai dormir o dia inteiro!',
    'Colhi flores lindas agora há pouco, vou colocar na mesa.',
    'Bora sim! Quero ver quem fisga o primeiro peixe hoje.',
    'Olha as galinhas e os porquinhos como estão animados!',
    'A sombra dessa árvore está deliciosa, vou descansar um pouquinho.',
    'Vamos apostar uma corrida até o balanço?',
  ],
};

export function createDialogueId(): string {
  return `dlg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function formatDialogueTime(timestamp: number): string {
  const date = new Date(timestamp);
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

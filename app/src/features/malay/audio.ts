/** 发音：网页同一套 mp3，从站点取。取不到就安静，不打断做题。 */
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { AUDIO_MAP } from '../../../../shared/malay/data/audioMap';

export const AUDIO_BASE = 'https://www.xmumdorm.com/malay/audio/';
let player: AudioPlayer | null = null;

export function audioUrl(text: string): string | null {
  const file = (AUDIO_MAP as Record<string, string>)[text];
  return file ? AUDIO_BASE + file : null;
}

export function speak(text: string): void {
  const uri = audioUrl(text);
  if (!uri) return;
  try {
    player ??= createAudioPlayer(null);
    player.replace({ uri });
    player.play();
  } catch {
    /* 播放失败不影响学习 */
  }
}

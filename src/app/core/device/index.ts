import { Injectable, Provider } from '@angular/core';
import { KeepAwake } from '@capacitor-community/keep-awake';
import { DeviceKeyboard, OnScreenKeyboard } from './keyboard';
import { DeviceSpeechInput, SpeechInput } from './listening';
import { DeviceReminders, Reminders } from './reminders';
import { DeviceSpeechOutput, SpeechOutput } from './speech';

export { ListeningUnavailableError, SpeechInput } from './listening';
export { OnScreenKeyboard } from './keyboard';
export { Reminders } from './reminders';
export type { Reminder } from './reminders';
export { CloudVoice } from './cloud-voice';
export type { AccountVoice, CloudVoiceSettings } from './cloud-voice';
export { CLOUD_VOICES, OPENAI_VOICES } from './cloud-voice-services';
export { holdNativeLayer } from './native-layer';
export { saveFile } from './save-file';
export { SpeechOutput } from './speech';
export type { SpeechKind } from './speech';

/** Port: keeps the screen on. */
export abstract class WakeLock {
  abstract set(on: boolean): Promise<void>;
}

@Injectable()
export class CapacitorWakeLock extends WakeLock {
  async set(on: boolean): Promise<void> {
    try {
      await (on ? KeepAwake.keepAwake() : KeepAwake.allowSleep());
    } catch {
      // Not supported here: the screen simply follows the system setting.
    }
  }
}

export function provideDevice(): Provider[] {
  return [
    { provide: SpeechOutput, useClass: DeviceSpeechOutput },
    { provide: SpeechInput, useClass: DeviceSpeechInput },
    { provide: Reminders, useClass: DeviceReminders },
    { provide: OnScreenKeyboard, useClass: DeviceKeyboard },
    { provide: WakeLock, useClass: CapacitorWakeLock },
  ];
}

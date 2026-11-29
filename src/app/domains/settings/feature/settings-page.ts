import { DOCUMENT, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import {
  AccountVoice,
  CLOUD_VOICES,
  CloudVoice,
  OPENAI_VOICES,
  SpeechOutput,
  saveFile,
} from '@core/device';
import { ServiceReset } from '@core/http/service-reset';
import { APP_LANGUAGES, TranslatePipe, TranslateService } from '@core/i18n';
import { BackupFile, BackupService } from '@core/storage';
import { EspSettings } from '@domains/media';
import { ObdSettings, SPEEDO_PCT_MAX, SPEEDO_PCT_MIN } from '@domains/telemetry';
import { Units } from '@shared/kernel/units';
import { RouterLink } from '@angular/router';
import { SheetPage } from '@shared/ui/sheet-page';
import { SettingsStore } from '../application/settings.store';
import { AppSettings, DeepPartial, cloudVoice, mergeSettings } from '../domain/settings';

type KeyName = keyof AppSettings['keys'];

/** Body colours offered for the 3D model. */
const SWATCHES = [
  '#2b2a45',
  '#8a8f98',
  '#d9dce1',
  '#101216',
  '#7a1f2b',
  '#1f4f7a',
  '#2f5d3a',
  '#b08a3e',
];

/**
 * Settings as in the prototype: collapsible groups, edited as a draft and
 * written with "Save".
 */
@Component({
  selector: 'app-settings-page',
  imports: [EspSettings, NgTemplateOutlet, ObdSettings, RouterLink, SheetPage, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './settings-page.html',
  styleUrl: './settings-page.scss',
  host: { '(input)': 'onInput($event)' },
})
export class SettingsPage {
  private readonly store = inject(SettingsStore);
  private readonly translate = inject(TranslateService);
  private readonly backup = inject(BackupService);
  private readonly cloudVoice = inject(CloudVoice);
  private readonly serviceReset = inject(ServiceReset);
  private readonly speech = inject(SpeechOutput);
  private readonly document = inject(DOCUMENT);

  /** Edited copy; reaches the store only on save. */
  protected readonly draft = signal<AppSettings>(this.store.settings());
  /**
   * Something is being typed into a field. Fields take their value on `change`, which
   * only fires when the field is left — and on the iPad a tap on the disabled "Save"
   * does not leave it. So typing alone enables "Save", and saving leaves the field first.
   */
  private readonly typing = signal(false);
  protected readonly dirty = computed(
    () => this.typing() || this.draft() !== this.store.settings(),
  );
  protected readonly saved = signal(false);

  protected readonly languages = APP_LANGUAGES;
  protected readonly language = signal(this.translate.lang);
  protected readonly swatches = SWATCHES;
  /** Placeholder showing what each key looks like. */
  protected readonly keyHints: Record<string, string> = {
    anthropic: 'sk-ant-…',
    openai: 'sk-…',
    xai: 'xai-…',
    elevenlabs: 'sk_…',
    google: 'AIza…',
    mapbox: 'pk.…',
    tomtom: 'developer.tomtom.com',
  };
  protected readonly visibleKeys = signal<ReadonlySet<KeyName>>(new Set());
  protected readonly backupError = signal(false);

  constructor() {
    // With a new key, or when ElevenLabs is chosen, its voices are fetched.
    const key = computed(() => {
      const { voice, keys } = this.draft();
      return voice.provider === 'elevenlabs' ? keys.elevenlabs : '';
    });
    effect(() => {
      if (key()) untracked(() => void this.loadElevenVoices());
    });
    const google = computed(() => {
      const { voice, keys } = this.draft();
      return voice.provider === 'auto' ? keys.google : '';
    });
    effect(() => {
      const [current, lang] = [google(), this.language()];
      if (current) untracked(() => void this.loadGoogleVoices(current, lang));
    });
  }

  protected patch(change: DeepPartial<AppSettings>): void {
    this.draft.update((draft) => mergeSettings(draft, change));
    this.saved.set(false);
  }

  /** Value of the control that fired the event. */
  protected text(event: Event): string {
    return (event.target as HTMLInputElement | HTMLSelectElement).value.trim();
  }

  protected on(event: Event): boolean {
    return this.text(event) === '1';
  }

  /** Positive number from the control, or `fallback` if it is empty or invalid. */
  protected num<T>(event: Event, fallback: T): number | T {
    const raw = this.text(event);
    const value = Number(raw);
    if (raw !== '' && Number.isFinite(value) && value > 0) return value;
    // The bound value may not change, so show the kept one explicitly.
    (event.target as HTMLInputElement).value = fallback === null ? '' : String(fallback);
    return fallback;
  }

  protected readonly speedoMin = SPEEDO_PCT_MIN;
  protected readonly speedoMax = SPEEDO_PCT_MAX;

  /** Speedometer correction in percent; empty means none, out of range is clamped. */
  protected speedoPct(event: Event): number {
    const raw = this.text(event).replace(',', '.');
    const value = Number(raw);
    const pct =
      raw === '' || !Number.isFinite(value)
        ? 0
        : Math.min(SPEEDO_PCT_MAX, Math.max(SPEEDO_PCT_MIN, Math.round(value * 10) / 10));
    (event.target as HTMLInputElement).value = String(pct);
    return pct;
  }

  /** Options per quantity, in the order shown. */
  protected readonly unitOptions: readonly { name: keyof Units; options: readonly string[] }[] = [
    { name: 'distance', options: ['km', 'mi'] },
    { name: 'temperature', options: ['c', 'f'] },
    { name: 'consumption', options: ['l100', 'kml', 'mpgUs', 'mpgUk'] },
    { name: 'volume', options: ['l', 'galUs', 'galUk'] },
    { name: 'pressure', options: ['kpa', 'bar', 'psi'] },
  ];

  /** Parts of the 3D view that can be switched off. */
  protected readonly sceneParts: readonly (keyof Omit<AppSettings['map']['scene'], 'quality'>)[] = [
    'sharpAerial',
    'sky',
    'shadows',
    'terrain',
    'swissBuildings',
    'swissTrees',
    'facades',
    'roadDetails',
    'googleNative',
  ];

  /** What may be spoken besides the navigation. */
  protected readonly spoken = ['warnings', 'infos', 'conversation'] as const;

  protected setSpoken(name: (typeof this.spoken)[number], event: Event): void {
    this.patch({ voice: { [name]: this.on(event) } });
  }

  protected readonly leftView = computed(() => {
    const { scene3d, gauge } = this.draft().map;
    if (scene3d) return gauge ? 'both' : '1';
    return gauge ? 'gauge' : '0';
  });

  protected setLeftView(view: string): void {
    const scene3d = view === '1' || view === 'both';
    this.patch({ map: { scene3d, gauge: view === 'gauge' || view === 'both' } });
  }

  protected setScenePart(part: string, event: Event): void {
    this.patch({ map: { scene: { [part]: this.on(event) } } });
  }

  private readonly googleVoices = signal<readonly string[]>([]);
  /** The known voices with a description first, then what Google has besides. */
  protected readonly cloudVoices = computed(() => [
    ...new Set<string>([...CLOUD_VOICES, this.draft().voice.cloudVoice, ...this.googleVoices()]),
  ]);

  protected cloudVoiceLabel(name: string): string {
    const known = (CLOUD_VOICES as readonly string[]).includes(name);
    return (known && this.translate.translate('settings.cloud_voices.' + name)) || name;
  }

  /** The list is an extra: without it the known voices stay. */
  private async loadGoogleVoices(key: string, lang: string): Promise<void> {
    const voices = await this.cloudVoice.googleVoices(key, lang).catch(() => []);
    if (key === this.draft().keys.google && lang === this.language()) this.googleVoices.set(voices);
  }

  protected readonly openaiVoices = OPENAI_VOICES;
  protected readonly voiceProblem = this.cloudVoice.problem;
  protected readonly accountVoices = signal<readonly AccountVoice[]>([]);
  protected readonly accountVoicesFailed = signal(false);

  /** Voices of the app language first; the chosen one even before they are loaded. */
  protected readonly elevenVoices = computed<readonly AccountVoice[]>(() => {
    const chosen = this.draft().voice.elevenVoice;
    const speaks = ({ languages }: AccountVoice) => languages.includes(this.language());
    const loaded = [...this.accountVoices()].sort((a, b) => Number(speaks(b)) - Number(speaks(a)));
    return !chosen.id || loaded.some(({ id }) => id === chosen.id)
      ? loaded
      : [{ ...chosen, languages: [] }, ...loaded];
  });

  protected voiceLabel({ name, languages }: AccountVoice): string {
    return languages.length ? `${name} (${languages.slice(0, 4).join(', ')})` : name;
  }

  protected async loadElevenVoices(): Promise<void> {
    const key = this.draft().keys.elevenlabs;
    this.accountVoicesFailed.set(false);
    if (!key) return this.accountVoices.set([]);
    try {
      const voices = await this.cloudVoice.accountVoices(key);
      if (key === this.draft().keys.elevenlabs) this.accountVoices.set(voices);
    } catch {
      if (key === this.draft().keys.elevenlabs) this.accountVoicesFailed.set(true);
    }
  }

  protected setElevenVoice(event: Event): void {
    const id = this.text(event);
    const name = this.elevenVoices().find((voice) => voice.id === id)?.name ?? '';
    this.patch({ voice: { elevenVoice: { id, name } } });
  }

  /** Speaks a sentence with what is chosen in the draft. */
  protected async tryVoice(): Promise<void> {
    const { voice } = this.draft();
    this.cloudVoice.configure(cloudVoice(this.draft()));
    const text = this.translate.translate('settings.voice_sample') ?? '';
    await this.speech.stop();
    await this.speech.speak(text, this.translate.lang, voice.rate, 'nav');
  }

  protected readonly pausesReset = signal(false);

  /** Services paused after a used up quota or a refused key are tried again. */
  protected resetPauses(): void {
    this.serviceReset.reset();
    this.pausesReset.set(true);
  }

  protected setUnit(name: keyof Units, event: Event): void {
    this.patch({ units: { [name]: this.text(event) } });
  }

  protected keyValue(name: KeyName): string {
    return this.draft().keys[name];
  }

  protected setKey(name: KeyName, event: Event): void {
    this.patch({ keys: { [name]: this.text(event) } });
  }

  protected toggleKey(name: KeyName): void {
    this.visibleKeys.update((visible) => {
      const next = new Set(visible);
      if (!next.delete(name)) next.add(name);
      return next;
    });
  }

  protected setLanguage(event: Event): void {
    const name = this.text(event);
    this.translate.lang = name;
    this.language.set(name);
  }

  /** Typing in a text or number field (not a selection, not the backup file). */
  protected onInput(event: Event): void {
    const target = event.target;
    if (target instanceof HTMLInputElement && target.type !== 'file') this.typing.set(true);
  }

  protected async save(): Promise<void> {
    // Leaving the field fires its `change` at once, so the typed value is in the draft.
    const active = this.document.activeElement;
    if (active instanceof HTMLInputElement) active.blur();
    this.typing.set(false);
    await this.store.update(this.draft());
    this.draft.set(this.store.settings());
    this.saved.set(true);
  }

  protected async exportBackup(): Promise<void> {
    const file = await this.backup.export();
    const blob = new Blob([JSON.stringify(file)], { type: 'application/json' });
    await saveFile(`codrivemate-backup-${file.exportedAt.slice(0, 10)}.json`, blob);
  }

  protected async importBackup(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      await this.backup.import(JSON.parse(await file.text()) as BackupFile);
      // Stores hold the old state in memory: start again from the imported data.
      location.reload();
    } catch {
      this.backupError.set(true);
    }
  }
}

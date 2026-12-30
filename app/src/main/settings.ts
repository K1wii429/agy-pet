import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_LITE_SETTINGS, type LiteSettings } from '@core/types';
import { getAppDataDir } from './paths';

function getSettingsPath(): string {
  return path.join(getAppDataDir(), 'settings.json');
}

export class SettingsStore {
  private current: LiteSettings = { ...DEFAULT_LITE_SETTINGS };

  constructor() {
    this.load();
  }

  load(): LiteSettings {
    try {
      const p = getSettingsPath();
      if (fs.existsSync(p)) {
        const raw = JSON.parse(fs.readFileSync(p, 'utf8')) as Partial<LiteSettings>;
        this.current = { ...DEFAULT_LITE_SETTINGS, ...raw };
      }
    } catch {
      this.current = { ...DEFAULT_LITE_SETTINGS };
    }
    return this.current;
  }

  get(): LiteSettings {
    return this.current;
  }

  update(patch: Partial<LiteSettings>): LiteSettings {
    this.current = { ...this.current, ...patch };
    this.save();
    return this.current;
  }

  private save(): void {
    try {
      fs.mkdirSync(getAppDataDir(), { recursive: true });
      const p = getSettingsPath();
      const tmp = `${p}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.current, null, 2), 'utf8');
      fs.renameSync(tmp, p);
    } catch {
      // ignore
    }
  }
}

import {Notice, Plugin} from 'obsidian';
import {DEFAULT_SETTINGS, PrunePluginSettings} from './types';
import {PruneSettingTab} from './settings';
import * as rules from './rules';

export default class PrunePlugin extends Plugin {
	settings: PrunePluginSettings;

	async onload() {
		await this.loadSettings();

		this.addCommand({
			id: 'tidy-vault',
			name: 'Vault',
			callback: () => this.pruneVault(),
		});

		this.addSettingTab(new PruneSettingTab(this.app, this));

		this.app.workspace.onLayoutReady(() => {
			if (this.settings.runOnStartup) {
				void this.pruneVault();
			}
		});
	}

	async pruneVault() {
		const count = await rules.pruneVault(this.app, this.settings);

		if (count > 0) {
			new Notice(`Prune: deleted ${count} note${count === 1 ? '' : 's'}.`);
		} else {
			new Notice('Prune: vault is already clean.');
		}
	}

	async loadSettings() {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData() as Partial<PrunePluginSettings>);
	}

	onunload() {}

	async saveSettings() {
		await this.saveData(this.settings);
	}
}

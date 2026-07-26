import { App, normalizePath, TFile } from 'obsidian';
import { PrunePluginSettings } from './types';

export const BACKUP_FOLDER = 'prune-backup';
export const ONE_MONTH_IN_MS = 30 * 24 * 60 * 60 * 1000;

export function getLinkedPaths(app: App): Set<string> {
	const linked = new Set<string>();
	const resolvedLinks = app.metadataCache.resolvedLinks;
	for (const sourcePath in resolvedLinks) {
		const targets = resolvedLinks[sourcePath];
		if (!targets) continue;
		const targetPaths = Object.keys(targets);
		if (targetPaths.length > 0) {
			linked.add(sourcePath);
			for (const targetPath of targetPaths) {
				linked.add(targetPath);
			}
		}
	}
	return linked;
}

export async function isNoteEmpty(app: App, file: TFile): Promise<boolean> {
	if (file.stat.size === 0) return true;
	if (file.stat.size > 10240) return false;
	const content = await app.vault.read(file);
	return content.trim().length === 0;
}

async function removeFile(app: App, file: TFile, settings: PrunePluginSettings): Promise<void> {
	if (settings.deleteMethod === 'backup') {
		const destPath = normalizePath(`${BACKUP_FOLDER}/${file.path}`);
		const destDir = normalizePath(destPath.substring(0, destPath.lastIndexOf('/')));

		if (!app.vault.getAbstractFileByPath(destDir)) {
			await app.vault.createFolder(destDir);
		}

		await app.vault.rename(file, destPath);
	} else {
		await app.fileManager.trashFile(file);
	}
}

function isInBackupFolder(file: TFile): boolean {
	return file.path.startsWith(BACKUP_FOLDER + '/');
}

export async function pruneVault(app: App, settings: PrunePluginSettings): Promise<number> {
	const files = app.vault.getMarkdownFiles();
	const paths = settings.protectLinkedNotes ? getLinkedPaths(app) : null;
	const prefix = settings.untitledPrefix;

	const oldNotesCutoff = settings.deleteOldNotes
		? Date.now() - parseInt(settings.oldNotesAge) * ONE_MONTH_IN_MS
		: null;

	const folderCleanupCutoff = (settings.deleteFromFolder && settings.targetFolder)
		? Date.now() - parseInt(settings.folderCleanupAge) * ONE_MONTH_IN_MS
		: null;

	let deleted = 0;

	for (const file of files) {
		if (isInBackupFolder(file)) continue;
		if (paths && paths.has(file.path)) continue;

		let shouldDelete = false;

		// Rule 1: Untitled notes
		if (settings.deleteUntitledNotes && prefix && isUntitled(file, prefix)) {
			if (!settings.onlyIfEmpty || (await isNoteEmpty(app, file))) {
				shouldDelete = true;
			}
		}

		// Rule 2: Empty notes
		if (!shouldDelete && settings.deleteEmptyNotes) {
			if (await isNoteEmpty(app, file)) {
				shouldDelete = true;
			}
		}

		// Rule 3: Old notes
		if (!shouldDelete && oldNotesCutoff !== null) {
			if (file.stat.mtime < oldNotesCutoff) {
				shouldDelete = true;
			}
		}

		// Rule 4: Target folder cleanup
		if (!shouldDelete && folderCleanupCutoff !== null && settings.targetFolder) {
			if (file.parent?.path === settings.targetFolder && file.stat.mtime < folderCleanupCutoff) {
				shouldDelete = true;
			}
		}

		if (shouldDelete) {
			await removeFile(app, file, settings);
			deleted++;
		}
	}

	return deleted;
}

export async function deleteUntitledNotes(app: App, settings: PrunePluginSettings, linkedPaths: Set<string> | null = null): Promise<number> {
	const prefix = settings.untitledPrefix;
	if (!prefix) return 0;

	const files = app.vault.getMarkdownFiles();
	const paths = linkedPaths ?? (settings.protectLinkedNotes ? getLinkedPaths(app) : null);
	let deleted = 0;

	for (const file of files) {
		if (isInBackupFolder(file)) continue;
		if (!isUntitled(file, prefix)) continue;
		if (paths && paths.has(file.path)) continue;

		if (settings.onlyIfEmpty) {
			if (!(await isNoteEmpty(app, file))) continue;
		}

		await removeFile(app, file, settings);
		deleted++;
	}

	return deleted;
}

export async function deleteEmptyNotes(app: App, settings: PrunePluginSettings, linkedPaths: Set<string> | null = null): Promise<number> {
	const files = app.vault.getMarkdownFiles();
	const paths = linkedPaths ?? (settings.protectLinkedNotes ? getLinkedPaths(app) : null);
	let deleted = 0;

	for (const file of files) {
		if (isInBackupFolder(file)) continue;
		if (paths && paths.has(file.path)) continue;

		if (await isNoteEmpty(app, file)) {
			await removeFile(app, file, settings);
			deleted++;
		}
	}
	return deleted;
}

export async function deleteOldNotes(app: App, settings: PrunePluginSettings, linkedPaths: Set<string> | null = null): Promise<number> {
	const months = parseInt(settings.oldNotesAge);
	const cutoff = Date.now() - months * ONE_MONTH_IN_MS;
	const files = app.vault.getMarkdownFiles();
	const paths = linkedPaths ?? (settings.protectLinkedNotes ? getLinkedPaths(app) : null);
	let deleted = 0;

	for (const file of files) {
		if (isInBackupFolder(file)) continue;
		if (file.stat.mtime >= cutoff) continue;
		if (paths && paths.has(file.path)) continue;

		await removeFile(app, file, settings);
		deleted++;
	}

	return deleted;
}

export async function deleteFromFolder(app: App, settings: PrunePluginSettings, linkedPaths: Set<string> | null = null): Promise<number> {
	const folderPath = settings.targetFolder;
	if (!folderPath) return 0;

	const months = parseInt(settings.folderCleanupAge);
	const cutoff = Date.now() - months * ONE_MONTH_IN_MS;
	const files = app.vault.getMarkdownFiles();
	const paths = linkedPaths ?? (settings.protectLinkedNotes ? getLinkedPaths(app) : null);
	let deleted = 0;

	for (const file of files) {
		if (isInBackupFolder(file)) continue;
		if (file.parent?.path !== folderPath) continue;
		if (file.stat.mtime >= cutoff) continue;
		if (paths && paths.has(file.path)) continue;

		await removeFile(app, file, settings);
		deleted++;
	}

	return deleted;
}

function isUntitled(file: TFile, prefix: string): boolean {
	const name = file.basename;
	if (name === prefix) return true;
	// Match "Untitled", "Untitled 1", "Untitled 2", etc.
	if (name.startsWith(prefix + ' ')) {
		const suffix = name.slice(prefix.length + 1);
		return /^\d+$/.test(suffix);
	}
	return false;
}

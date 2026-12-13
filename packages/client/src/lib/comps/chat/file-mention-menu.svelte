<script lang="ts">
	import { autoUpdate, computePosition, flip, offset, shift, type VirtualElement } from '@floating-ui/dom';
	import FileText from 'lucide-svelte/icons/file-text';
	import type { FileMention } from './chat-mention-plugin';

	let {
		files,
		selectedIndex,
		anchor,
		onFilePick,
		onClose
	}: {
		files: FileMention[];
		selectedIndex: number;
		anchor: VirtualElement;
		onFilePick: (file: FileMention, event?: MouseEvent) => void;
		onClose: () => void;
	} = $props();

	let menuElement: HTMLDivElement | null = $state(null);
	let hoveredIndex = $state<number | null>(null);
	let previewFile = $derived(
		hoveredIndex !== null ? files[hoveredIndex] : files[selectedIndex]
	);

	$effect(() => {
		const node = menuElement;
		if (!node) return;
		const reference = anchor;
		if (!node.matches(':popover-open')) node.showPopover();
		return autoUpdate(reference, node, async () => {
			const { x, y } = await computePosition(reference, node, {
				placement: 'bottom-start', strategy: 'fixed',
				middleware: [offset(6), flip(), shift({ padding: 8, crossAxis: true })]
			});
			node.style.left = x + 'px';
			node.style.top = y + 'px';
		});
	});

	$effect(() => {
		menuElement?.querySelectorAll('button')[selectedIndex]?.scrollIntoView({ block: 'nearest' });
	});
</script>

<div
	bind:this={menuElement}
	class="file-mention-menu menu-surface flex"
	popover="manual"
	aria-label="Mention a file"
	role="menu"
	tabindex="-1"
	onmousedown={(event) => event.stopPropagation()}
	onkeydown={(event) => {
		if (event.key === 'Escape') onClose();
	}}
>
	<div class="min-w-0 w-64 p-1">
		<p class="p-2 text-xs text-surface-600-400">Mention a file</p>
		<div class="flex max-h-64 flex-col gap-1 overflow-y-auto">
			{#each files as file, index (file.reference)}
				<button
					type="button"
					role="menuitem"
					class:selected={index === selectedIndex}
					onmouseenter={() => hoveredIndex = index}
					onmouseleave={() => hoveredIndex = null}
					onmousedown={(event) => event.preventDefault()}
					onclick={(event) => onFilePick(file, event)}
				>
					<FileText size={15} class="shrink-0 opacity-60" />
					<span class="min-w-0">
						<span class="block truncate">{file.name}</span>
						<span class="block truncate text-[11px] opacity-50">{file.path}</span>
					</span>
				</button>
			{/each}
			{#if files.length === 0}
				<div class="px-2 py-2 text-xs opacity-60">No files found</div>
			{/if}
		</div>
	</div>

	{#if previewFile}
		<div class="file-mention-preview flex w-[280px] items-center justify-center border-l border-surface-100-900 p-3">
			{#if previewFile.kind === 'image'}
				<img
					src={previewFile.url}
					alt={previewFile.name}
					class="max-h-[200px] max-w-full rounded object-contain"
				/>
			{:else}
				<div class="flex h-32 w-full flex-col items-center justify-center rounded bg-surface-100-900 p-4 text-center">
					<FileText size={28} class="mb-2 opacity-50" />
					<span class="max-w-full truncate text-xs">{previewFile.name}</span>
					<span class="mt-1 text-[11px] opacity-50">{previewFile.mimeType}</span>
				</div>
			{/if}
		</div>
	{/if}
</div>

<style>
	.file-mention-menu {
		max-width: calc(100vw - 16px);
		max-height: calc(100dvh - 16px);
	}

	.file-mention-menu button.selected {
		background: var(--app-selected);
	}

	@media (max-width: 720px) {
		.file-mention-preview {
			display: none;
		}

		.file-mention-menu button {
			min-height: 44px;
		}
	}
</style>

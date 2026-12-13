<script lang="ts">
	import Check from 'lucide-svelte/icons/check';
	import ChevronDown from 'lucide-svelte/icons/chevron-down';
	import Ellipsis from 'lucide-svelte/icons/ellipsis';
	import Pin from 'lucide-svelte/icons/pin';
	import PinOff from 'lucide-svelte/icons/pin-off';
	import type { ThreadSummary } from '../api-client';
	import { useWorkspaceUi } from '../workspace-ui-context';
	import ContextMenu from './ui/context-menu.svelte';

	const ui = useWorkspaceUi();
	const layout = ui.layout;
	const pinned = $derived(ui.threads.filter(thread => layout.pins.includes(thread.id)));
	const others = $derived(ui.threads.filter(thread => !layout.pins.includes(thread.id)));
	const sections = $derived([
		{ name: 'Pinned', items: pinned },
		{ name: 'Threads', items: others }
	]);
	let collapsed = $state<Record<string, boolean>>({});

	function sorted(threads: ThreadSummary[]) {
		return layout.sortByName
			? [...threads].sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }))
			: threads;
	}
</script>

<div class="thread-list">
	{#each sections as section (section.name)}
		{@const isPinned = section.name === 'Pinned'}
		{#if !isPinned || section.items.length}
			<div class="thread-section">
				<button class="threads-toggle" aria-expanded={!collapsed[section.name]}
					onclick={() => collapsed[section.name] = !collapsed[section.name]}>
					{section.name} <ChevronDown size={14} />
				</button>
				{#if !isPinned && ui.threads.length > 1}
					<ContextMenu label="Sort threads">
						{#snippet trigger(attributes)}
							<button {...attributes} class="thread-action" aria-label="Sort threads">
								<Ellipsis size={16} />
							</button>
						{/snippet}
						{#snippet content()}
							{#each ['Recent activity', 'Name'] as order}
								{@const byName = order === 'Name'}
								<button role="menuitemradio" aria-checked={layout.sortByName === byName}
									onclick={() => layout.setThreadOrder(byName)}>
									<span class="flex-1">{order}</span>
									{#if layout.sortByName === byName}<Check size={16} />{/if}
								</button>
							{/each}
						{/snippet}
					</ContextMenu>
				{/if}
			</div>
			{#if !collapsed[section.name]}
				{#each sorted(section.items) as thread (thread.id)}
					<div class="thread-row">
						<button
							title={thread.title}
							aria-current={layout.activeThreadId === thread.id ? 'page' : undefined}
							onclick={() => void ui.openThread(thread.id)}
						>
							<span class="truncate">{thread.title}</span>
						</button>
						<button class="thread-action" aria-label={(isPinned ? 'Unpin ' : 'Pin ') + thread.title}
							title={isPinned ? 'Unpin thread' : 'Pin thread'}
							onclick={() => { layout.togglePin(thread.id); collapsed.Pinned = false; }}>
							{#if isPinned}<PinOff size={14} />{:else}<Pin size={14} />{/if}
						</button>
					</div>
				{/each}
			{/if}
		{/if}
	{/each}
	{#if !ui.loading && ui.currentWorkspaceId && !ui.threads.length}
		<p class="p-2 text-surface-600-400">No threads yet.</p>
	{/if}
</div>

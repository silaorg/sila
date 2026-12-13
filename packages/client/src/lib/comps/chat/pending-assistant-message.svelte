<script lang="ts">
	import type { ThreadProgress } from '../../api-client';
	import ToolUsageItem from './tool-usage-item.svelte';

	let { progress }: { progress: ThreadProgress | null } = $props();
	const statusLabel = $derived(
		progress?.status === 'acting'
			? 'Acting'
			: progress?.status === 'thinking'
				? 'Thinking'
				: 'Processing'
	);
</script>

<div class="text-sm text-surface-600-400">
	<span class="loading-dots" role="status">{statusLabel}</span>
	{#if progress?.activities.length}
		<div class="mt-2 flex flex-col gap-2">
			{#each progress.activities.slice(-5) as activity (activity.id)}
				<ToolUsageItem {activity} />
			{/each}
		</div>
	{/if}
</div>

<script lang="ts">
	import ChevronDown from 'lucide-svelte/icons/chevron-down';
	import ChevronRight from 'lucide-svelte/icons/chevron-right';
	import Check from 'lucide-svelte/icons/check';
	import Copy from 'lucide-svelte/icons/copy';
	import { onDestroy } from 'svelte';
	import type { ThreadMessage } from '../../api-client';
	import MessageText from './message-text.svelte';
	import ToolUsageItem from './tool-usage-item.svelte';

	let { message, threadId }: { message: ThreadMessage; threadId: string } = $props();
	let expanded = $state(false);
	const activities = $derived(message.activities ?? []);

	let copyLabel = $state('Copy response');
	let reset: ReturnType<typeof setTimeout>;

	async function copyResponse() {
		try {
			await navigator.clipboard.writeText(message.text);
			copyLabel = 'Copied';
		} catch {
			copyLabel = 'Could not copy';
		}
		clearTimeout(reset);
		reset = setTimeout(() => copyLabel = 'Copy response', 1800);
	}

	onDestroy(() => clearTimeout(reset));
</script>

<article class="assistant-message" aria-label="Heswe AI">
	{#if activities.length > 0}
		<button
			type="button"
			class="tool-toggle"
			aria-expanded={expanded}
			onclick={() => expanded = !expanded}
		>
			Tool activity
			{#if expanded}<ChevronDown size={14} />{:else}<ChevronRight size={14} />{/if}
		</button>
		{#if expanded}
			<div class="my-2 flex max-h-96 flex-col gap-2 overflow-y-auto text-sm">
				{#each activities as activity (activity.id)}
					<ToolUsageItem {activity} />
				{/each}
			</div>
		{/if}
	{/if}
	<MessageText text={message.text} {threadId} />
	{#if message.text}
		<div class="response-actions">
			<button type="button" class="chrome-icon-button" aria-label="Copy response"
				title={copyLabel} onclick={copyResponse}>
				{#if copyLabel === 'Copied'}<Check size={16} />{:else}<Copy size={16} />{/if}
			</button>
			<span role="status">{copyLabel === 'Copy response' ? '' : copyLabel}</span>
		</div>
	{/if}
</article>

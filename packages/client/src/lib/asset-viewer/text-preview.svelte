<script lang="ts">
	let { url, size }: { url: string; size: number } = $props();
	type Preview = { phase: 'loading' } | { phase: 'ready'; text: string } | { phase: 'error'; message: string };
	let preview = $state<Preview>({ phase: 'loading' });

	$effect(() => {
		if (size > 2 * 1024 * 1024) {
			preview = { phase: 'error', message: 'This file is too large to preview.' };
			return;
		}
		preview = { phase: 'loading' };

		const controller = new AbortController();
		void fetch(url, { signal: controller.signal })
			.then((response) => {
				if (!response.ok) throw new Error(`Preview failed with HTTP ${response.status}.`);
				return response.text();
			})
			.then((value) => {
				if (!controller.signal.aborted) preview = { phase: 'ready', text: value };
			})
			.catch((error) => {
				if (!controller.signal.aborted) {
					preview = { phase: 'error', message: error instanceof Error ? error.message : 'Could not preview file.' };
				}
			});
		return () => controller.abort();
	});
</script>

{#if preview.phase === 'error'}
	<p class="text-sm text-surface-500">{preview.message}</p>
{:else if preview.phase === 'loading'}
	<p class="text-sm text-surface-500" role="status">Loading preview…</p>
{:else}
	<pre class="whitespace-pre-wrap break-words font-mono text-sm">{preview.text}</pre>
{/if}

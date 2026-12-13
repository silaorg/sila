<script lang="ts">
	let { url, size }: { url: string; size: number } = $props();
	type Preview =
		| { status: 'loading' }
		| { status: 'ready'; text: string }
		| { status: 'error'; message: string };
	let preview = $state<Preview>({ status: 'loading' });

	function checkSize(bytes: number) {
		if (bytes > 2 * 1024 * 1024) throw new Error('This file is too large to preview.');
	}

	async function readText(url: string, size: number, signal: AbortSignal) {
		checkSize(size);
		const response = await fetch(url, { signal });
		if (!response.ok) throw new Error(`Preview failed with HTTP ${response.status}.`);
		if (!response.headers.has('content-encoding')) {
			checkSize(Number(response.headers.get('content-length')));
		}
		if (!response.body) return '';

		const reader = response.body.getReader();
		const decoder = new TextDecoder();
		let text = '';
		let bytes = 0;
		try {
			while (true) {
				const { value, done } = await reader.read();
				if (done) return text + decoder.decode();
				bytes += value.byteLength;
				checkSize(bytes);
				text += decoder.decode(value, { stream: true });
			}
		} finally {
			reader.releaseLock();
		}
	}

	$effect(() => {
		const controller = new AbortController();
		preview = { status: 'loading' };
		void readText(url, size, controller.signal).then(
			(text) => {
				if (!controller.signal.aborted) preview = { status: 'ready', text };
			},
			(error) => {
				if (controller.signal.aborted) return;
				controller.abort();
				preview = {
					status: 'error',
					message: error instanceof Error ? error.message : 'Could not preview file.'
				};
			}
		);
		return () => controller.abort();
	});
</script>

{#if preview.status === 'loading'}
	<p class="text-sm text-surface-500" role="status">Loading preview…</p>
{:else if preview.status === 'error'}
	<p class="text-sm text-surface-500">{preview.message}</p>
{:else}
	<pre class="whitespace-pre-wrap break-words font-mono text-sm">{preview.text}</pre>
{/if}

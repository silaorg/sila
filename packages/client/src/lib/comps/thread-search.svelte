<script lang="ts">
	import Search from 'lucide-svelte/icons/search';
	import X from 'lucide-svelte/icons/x';
	import { onMount, tick } from 'svelte';
	import { useWorkspaceUi } from '../workspace-ui-context';
	import Modal from './ui/modal.svelte';

	const ui = useWorkspaceUi();
	let query = $state('');
	let selected = $state(0);
	let input: HTMLInputElement;
	const results = $derived(ui.threads.filter((thread) =>
		[thread.title, thread.preview].some((text) => text.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
	));

	function close() {
		ui.layout.searchOpen = false;
	}

	function choose(id: string) {
		close();
		void ui.openThread(id);
	}

	async function navigate(event: KeyboardEvent) {
		if (!results.length) return;
		if (event.key === 'Enter') {
			event.preventDefault();
			if (results[selected]) choose(results[selected].id);
			return;
		}
		if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
		event.preventDefault();
		selected = (selected + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
		await tick();
		document.getElementById('result-' + selected)?.scrollIntoView({ block: 'nearest' });
	}

	onMount(() => { void tick().then(() => input?.focus()); });
</script>

<Modal label="Search threads" onClose={close}>
	<section class="swins-window thread-search">
		<header class="swins-header">
			<Search size={18} />
			<input
				type="search" placeholder="Search threads" aria-label="Search threads"
				bind:this={input} bind:value={query} oninput={() => selected = 0}
				onkeydown={navigate}
			/>
			<button class="chrome-icon-button" aria-label="Close search" onclick={close}><X size={18} /></button>
		</header>
		<div class="thread-list">
			{#each results as thread, index (thread.id)}
				<button
					id={'result-' + index}
					class:selected={index === selected}
					onpointermove={() => selected = index}
					onclick={() => choose(thread.id)}
				>
					<span class="min-w-0">
						<span class="block truncate">{thread.title}</span>
						{#if thread.preview}<small class="block truncate">{thread.preview}</small>{/if}
					</span>
				</button>
			{:else}
				<p class="p-4 text-surface-600-400">{query ? 'No matching threads.' : 'No threads yet.'}</p>
			{/each}
		</div>
	</section>
</Modal>

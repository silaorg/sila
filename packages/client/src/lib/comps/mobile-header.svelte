<script lang="ts">
	import Plus from 'lucide-svelte/icons/plus';
	import X from 'lucide-svelte/icons/x';
	import { useWorkspaceUi } from '../workspace-ui-context';
	import SidebarToggle from './SidebarToggle.svelte';
	import Modal from './ui/modal.svelte';

	const ui = useWorkspaceUi();
	const tabs = ui.layout.ttabs;
	const open = $derived(Object.values(tabs.getTiles()).filter((tile) => tile.type === 'tab'));
	let overview = $state(false);
	function dismiss() {
		overview = false;
	}
	function create() {
		dismiss();
		void ui.createThread();
	}
</script>

<header class="mobile-header">
	<SidebarToggle />
	<strong class="min-w-0 flex-1 truncate text-center">
		{tabs.getFocusedActiveTabTile()?.name ?? 'Heswe AI'}
	</strong>
	<button class="chrome-icon-button" aria-label="New thread" onclick={create}><Plus size={20} /></button>
	<button class="chrome-icon-button" aria-label={`Tabs (${open.length})`} onclick={() => overview = true}>
		<span class="tabs-count">{open.length}</span>
	</button>
</header>

{#if overview}
	<Modal label="Open tabs" onClose={dismiss}>
		<section class="swins-window tab-overview">
			<header class="swins-header">
				<h2>{open.length} {open.length === 1 ? 'tab' : 'tabs'}</h2>
				<button onclick={dismiss}>Done</button>
			</header>
			<div class="tab-cards">
				{#each open as tab (tab.id)}
					{@const threadId = tabs.getTabContent(tab.id)?.data?.componentProps?.threadId}
					{@const preview = ui.threads.find(thread => thread.id === threadId)?.preview}
					<article class:current={tab.id === tabs.focusedActiveTab}>
						<button onclick={() => { tabs.setFocusedActiveTab(tab.id); dismiss(); }}>
							<strong>{tab.name}</strong>
							{#if preview}<p>{preview}</p>{/if}
							{#if tab.id === tabs.focusedActiveTab}<small>Current tab</small>{/if}
						</button>
						<button class="chrome-icon-button" aria-label={'Close ' + tab.name} onclick={() => tabs.closeTab(tab.id)}>
							<X size={18} />
						</button>
					</article>
				{:else}
					<p>No open tabs.</p>
				{/each}
			</div>
			<footer><button class="btn preset-filled-primary-500" onclick={create}><Plus size={18} /> New thread</button></footer>
		</section>
	</Modal>
{/if}

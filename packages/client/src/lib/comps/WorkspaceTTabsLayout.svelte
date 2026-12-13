<script lang="ts">
	import { TTabsRoot } from 'ttabs-svelte';
	import { onMount, tick } from 'svelte';
	import { useWorkspaceUi } from '../workspace-ui-context';
	import { trapFocus } from '../utils/trap-focus';
	import MobileHeader from './mobile-header.svelte';
	import ThreadSearch from './thread-search.svelte';
	import WorkspaceSidebar from './WorkspaceSidebar.svelte';

	const workspaceUi = useWorkspaceUi();
	const layout = workspaceUi.layout;
	let navigation: HTMLElement | undefined = $state();

	function displayActivePanel(node: HTMLElement, initial: { narrow: boolean; panelId: string | null }) {
		let options = initial;
		const sync = () => {
			const panels = [...node.querySelectorAll<HTMLElement>('.ttabs-panel')];
			const active = panels.find((panel) => panel.dataset.tileId === options.panelId) ?? panels[0];
			for (const panel of panels) {
				panel.classList.toggle('ai-active-panel', panel === active);
				panel.inert = options.narrow && panel !== active;
			}
		};
		const observer = new MutationObserver((mutations) => {
			if (mutations.some((mutation) => [...mutation.addedNodes, ...mutation.removedNodes].some((node) =>
				node instanceof Element && (node.matches('.ttabs-panel') || node.querySelector('.ttabs-panel')),
			))) sync();
		});
		observer.observe(node, { childList: true, subtree: true });
		sync();
		return {
			update(next: typeof initial) { options = next; sync(); },
			destroy() { observer.disconnect(); },
		};
	}

	onMount(() => {
		const mobile = window.matchMedia('(max-width: 720px)');
		const compact = window.matchMedia('(max-width: 900px)');
		const update = () => layout.setViewport(mobile.matches, compact.matches);
		update();
		mobile.addEventListener('change', update);
		compact.addEventListener('change', update);
		return () => {
			mobile.removeEventListener('change', update);
			compact.removeEventListener('change', update);
		};
	});

	$effect(() => {
		if (!layout.overlaySidebarOpen) return;
		const previousFocus = document.activeElement;
		void tick().then(() => navigation?.focus());
		return () => {
			if (previousFocus instanceof HTMLElement) previousFocus.focus();
		};
	});

	function handleNavigationKey(event: KeyboardEvent) {
		if (event.defaultPrevented || (event.target as Element).closest('dialog')) return;
		if (event.key === 'Escape') {
			event.preventDefault();
			layout.overlaySidebarOpen = false;
		}
		trapFocus(event);
	}
</script>

<div
	class="workspace-tiles"
	style:--sidebar-width={`${layout.sidebar.widthWhenOpen}px`}
	class:workspace-sidebar-overlay={layout.usesSidebarOverlay}
	inert={layout.overlaySidebarOpen}
>
	{#if layout.isMobile}<MobileHeader />{/if}
	<div class="workspace-panes" use:displayActivePanel={{ narrow: layout.isMobile, panelId: layout.ttabs.activePanel }}>
		<TTabsRoot ttabs={layout.ttabs} />
	</div>
</div>

{#if layout.overlaySidebarOpen}
	<div class="mobile-navigation-layer">
		<button
			class="app-backdrop"
			type="button"
			aria-label="Close navigation"
			tabindex="-1"
			onclick={() => layout.overlaySidebarOpen = false}
		></button>
		<div
			class="mobile-navigation"
			role="dialog"
			aria-modal="true"
			aria-label="Workspace navigation"
			tabindex="-1"
			bind:this={navigation}
			onkeydown={handleNavigationKey}
		>
			<WorkspaceSidebar overlay />
		</div>
	</div>
{/if}

{#if layout.searchOpen}<ThreadSearch />{/if}

<script lang="ts">
	import FolderOpen from 'lucide-svelte/icons/folder-open';
	import ThreadList from './thread-list.svelte';
	import Search from 'lucide-svelte/icons/search';
	import SquarePen from 'lucide-svelte/icons/square-pen';
	import { useWorkspaceUi } from '../workspace-ui-context';
	import SidebarToggle from './SidebarToggle.svelte';
	import WorkspaceSettingsButton from './WorkspaceSettingsButton.svelte';
	import WorkspaceSwitcher from './WorkspaceSwitcher.svelte';

	const ui = useWorkspaceUi();
	let { overlay = false }: { overlay?: boolean } = $props();
	const unavailable = $derived(!ui.currentWorkspaceId || ui.switchingWorkspace);
</script>

<aside
	class="workspace-sidebar"
	aria-hidden={!overlay && (ui.layout.usesSidebarOverlay || !ui.layout.sidebar.isOpen)}
	inert={!overlay && (ui.layout.usesSidebarOverlay || !ui.layout.sidebar.isOpen)}
	aria-label="Workspace"
	data-testid="sidebar"
>
	<header class="workspace-toolbar">
		<button
			class="chrome-icon-button" aria-label="Search threads" title="Search threads"
			aria-keyshortcuts="Meta+P Control+P" disabled={unavailable}
			onclick={() => ui.layout.searchOpen = true}
		><Search size={17} /></button>
		<SidebarToggle />
	</header>
	<div class="sidebar-actions">
		<button disabled={unavailable} onclick={() => void ui.createThread()}>
			<SquarePen size={17} /> New thread
			<kbd>{typeof navigator !== 'undefined' && navigator.platform.startsWith('Mac') ? '⌘T' : 'Ctrl+T'}</kbd>
		</button>
		<button disabled={unavailable} onclick={ui.openFiles}>
			<FolderOpen size={17} /> Files
		</button>
	</div>
	<ThreadList />
	<footer class="sidebar-footer">
		<WorkspaceSwitcher />
		<WorkspaceSettingsButton />
	</footer>
</aside>

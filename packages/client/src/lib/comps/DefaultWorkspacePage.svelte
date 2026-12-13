<script lang="ts">
	import { useWorkspaceUi } from '../workspace-ui-context';
	import SidebarToggle from './SidebarToggle.svelte';
	import HesweAiLogo from './heswe-ai-logo.svelte';

	const workspaceUi = useWorkspaceUi();
</script>

<div class="empty-workspace">
	<div class="empty-titlebar">
		{#if workspaceUi.layout.usesSidebarOverlay || !workspaceUi.layout.sidebar.isOpen}
			<SidebarToggle />
		{/if}
	</div>
	{#if workspaceUi.loading}
		<p>Connecting…</p>
	{:else}
		<div class="empty-content">
			<HesweAiLogo height={54} />
			{#if !workspaceUi.currentWorkspaceId}
				<h2>Create your first workspace</h2>
				<p>Keep conversations, files and agent settings together for a project or team.</p>
				<button class="btn preset-filled-primary-500" onclick={workspaceUi.openCreateWorkspace}>
					Create workspace
				</button>
			{:else}
				<h2>What do you want to work on?</h2>
				<p>Open a thread from the sidebar or start a new conversation.</p>
				<button class="btn preset-filled-primary-500" onclick={() => void workspaceUi.createThread()}>
					New thread
				</button>
			{/if}
		</div>
	{/if}
</div>

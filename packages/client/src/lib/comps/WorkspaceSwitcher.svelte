<script lang="ts">
	import Check from 'lucide-svelte/icons/check';
	import ChevronDown from 'lucide-svelte/icons/chevron-down';
	import LogOut from 'lucide-svelte/icons/log-out';
	import Plus from 'lucide-svelte/icons/plus';
	import { useWorkspaceUi } from '../workspace-ui-context';
	import ContextMenu from './ui/context-menu.svelte';

	const ui = useWorkspaceUi();
	const current = $derived(ui.workspaces.find((workspace) => workspace.id === ui.currentWorkspaceId));
</script>

<ContextMenu label="Switch workspace">
	{#snippet trigger(attributes)}
		<button
			{...attributes}
			type="button"
			class="workspace-button"
			aria-label="Switch workspace"
			disabled={ui.switchingWorkspace}
		>
			<strong class="truncate">{current?.name ?? 'Choose a workspace'}</strong>
			<ChevronDown size={15} class="shrink-0" />
		</button>
	{/snippet}
	{#snippet content()}
		<div class="workspace-menu">
			<div class="workspace-list">
				{#each ui.workspaces as workspace (workspace.id)}
					<button
						type="button"
						role="menuitemradio"
						aria-checked={workspace.id === ui.currentWorkspaceId}
						aria-label={`Switch to ${workspace.name}`}
						onclick={() => {
							ui.layout.overlaySidebarOpen = false;
							void ui.selectWorkspace(workspace.id);
						}}
					>
						<span class="min-w-0 flex-1 truncate">{workspace.name}</span>
						{#if workspace.id === current?.id}<Check size={16} />{/if}
					</button>
				{/each}
			</div>
			<button type="button" role="menuitem" onclick={ui.openCreateWorkspace}>
				<Plus size={16} /> Create workspace
			</button>
			<hr />
			<div class="account-info">
				<strong class="block truncate">{ui.user.name}</strong>
				<span class="block truncate">{ui.user.email}</span>
			</div>
			<button type="button" role="menuitem" onclick={() => void ui.signOut()}>
				<LogOut size={16} /> Sign out
			</button>
		</div>
	{/snippet}
</ContextMenu>

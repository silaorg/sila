<script lang="ts">
	import ChevronLeft from 'lucide-svelte/icons/chevron-left';
	import X from 'lucide-svelte/icons/x';
	import { useWorkspaceUi } from '../workspace-ui-context';
	import Modal from '../comps/ui/modal.svelte';

	const workspaceUi = useWorkspaceUi();
	const swins = $derived(workspaceUi.swins);

	function closeAll() {
		swins.clear();
	}
</script>

{#if swins.current}
	<Modal label={swins.current.title ?? swins.current.componentId} onClose={() => swins.pop()}>
		{#each swins.windows as window, index (window.id)}
			{@const entry = swins.componentRegistry[window.componentId]}
			<div
				class="swins-window"
				class:settings-window={window.componentId === 'settings'}
				class:files-window={window.componentId === 'files' || window.componentId === 'file-picker'}
				class:hidden={index !== swins.windows.length - 1}
				class:form-window={window.componentId === 'create-workspace'}
			>
				{#if entry}
					<header class="swins-header">
						<div>
							{#if index > 0}
								<button
									type="button"
									class="chrome-icon-button"
									aria-label="Go back"
									onclick={() => swins.pop()}
								>
									<ChevronLeft size={18} />
								</button>
							{/if}
						</div>

						<ol class="flex min-w-0 flex-1 items-center justify-center gap-3 text-[13px] font-semibold">
							{#each swins.windows.slice(0, index + 1) as breadcrumb, breadcrumbIndex}
								{#if breadcrumbIndex > 0}
									<li class="opacity-50" aria-hidden="true">&rsaquo;</li>
								{/if}
								<li>
									{#if breadcrumbIndex === index}
										{breadcrumb.title ?? breadcrumb.componentId}
									{:else}
										<button
											type="button"
											class="opacity-60 hover:underline"
											onclick={() => swins.popToWindow(breadcrumb.id)}
										>
											{breadcrumb.title ?? breadcrumb.componentId}
										</button>
									{/if}
								</li>
							{/each}
						</ol>

						<div>
							<button
								type="button"
								class="chrome-icon-button"
								aria-label="Close all"
								onclick={closeAll}
							>
								<X size={18} />
							</button>
						</div>
					</header>

					<div class="swins-content">
						<entry.component {...entry.defaultProps} {...window.props} />
					</div>
				{:else}
					<p class="p-3 text-center text-error-500">
						Component not found: {window.componentId}
					</p>
				{/if}
			</div>
		{/each}
	</Modal>
{/if}

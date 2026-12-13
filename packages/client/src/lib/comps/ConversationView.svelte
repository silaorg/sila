<script lang="ts">
	import ArrowDown from 'lucide-svelte/icons/arrow-down';
	import FileUp from 'lucide-svelte/icons/file-up';
	import { tick } from 'svelte';
	import { useWorkspaceUi } from '../workspace-ui-context';
	import ChatMessageByAssistant from './chat/chat-message-by-assistant.svelte';
	import ChatMessageByUser from './chat/chat-message-by-user.svelte';
	import MessageComposer from './chat/message-composer.svelte';
	import PendingAssistantMessage from './chat/pending-assistant-message.svelte';

	let { threadId }: { threadId: string } = $props();
	const workspaceUi = useWorkspaceUi();
	let sending = $state(false);
	let localError = $state('');
	let scrollableElement: HTMLElement | null = $state(null);
	let composer: { handleFiles: (files: FileList | File[]) => void } | null = $state(null);
	let shouldAutoScroll = true;
	let jumping = false;
	let showScrollDown = $state(false);
	let isDraggingFiles = $state(false);
	let dragDepth = 0;
	let thread = $derived(workspaceUi.getThread(threadId));
	const empty = $derived(!thread?.messages.length && !thread?.progress && !sending);
	let threadSummary = $derived(
		workspaceUi.threads.find((item) => item.id === threadId) ?? null
	);

	$effect(() => {
		if (threadSummary && !thread) void workspaceUi.openThread(threadId);
	});

	async function submitMessage(text: string, attachments: string[]) {
		if (sending) return;
		sending = true;
		shouldAutoScroll = true;
		localError = '';
		await tick();
		scrollToBottom();
		try {
			await workspaceUi.sendMessage(threadId, text, attachments);
		} catch (error) {
			localError = error instanceof Error ? error.message : 'Could not send the message.';
			throw error;
		} finally {
			sending = false;
		}
	}

	// Keep following the newest reply when the composer, images or viewport
	// change size. Leave the scroll position alone while reading earlier turns.
	function followLatest(messages: HTMLElement) {
		const observer = new ResizeObserver(() => {
			if (shouldAutoScroll) scrollToBottom();
			else updateScrollState();
		});
		observer.observe(messages);
		if (messages.parentElement) observer.observe(messages.parentElement);
		return { destroy: () => observer.disconnect() };
	}

	function updateScrollState() {
		if (!scrollableElement) return;
		const distance =
			scrollableElement.scrollHeight
			- scrollableElement.scrollTop
			- scrollableElement.clientHeight;
		if (distance <= 2) jumping = false;
		shouldAutoScroll = jumping || distance <= 2;
		showScrollDown = !jumping && distance > 40;
	}

	function scrollToBottom(smooth = false) {
		if (!scrollableElement) return;
		jumping = smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches;
		scrollableElement.scrollTo({
			top: scrollableElement.scrollHeight,
			behavior: jumping ? 'smooth' : 'instant'
		});
		showScrollDown = false;
		shouldAutoScroll = true;
	}

	function dragHasFiles(event: DragEvent) {
		return Array.from(event.dataTransfer?.types ?? []).includes('Files');
	}
</script>

<section
	class="relative flex h-full min-w-0 flex-col overflow-hidden"
	aria-label="Chat"
	ondragenter={(event) => {
		if (!dragHasFiles(event)) return;
		event.preventDefault();
		dragDepth += 1;
		isDraggingFiles = true;
	}}
	ondragover={(event) => {
		if (dragHasFiles(event)) event.preventDefault();
	}}
	ondragleave={(event) => {
		if (!dragHasFiles(event)) return;
		event.preventDefault();
		dragDepth = Math.max(0, dragDepth - 1);
		if (dragDepth === 0) isDraggingFiles = false;
	}}
	ondrop={(event) => {
		if (!dragHasFiles(event)) return;
		event.preventDefault();
		dragDepth = 0;
		isDraggingFiles = false;
		const files = event.dataTransfer?.files;
		if (files?.length) composer?.handleFiles(files);
	}}
>
	{#if isDraggingFiles}
		<div
			class="pointer-events-none absolute inset-0 z-50 flex items-center justify-center bg-surface-50/80 backdrop-blur-sm dark:bg-surface-950/80"
		>
			<div
				class="flex animate-pulse flex-col items-center gap-4 rounded-xl border-2 border-dashed border-primary-500 bg-surface-50 p-8 shadow-lg dark:bg-surface-900"
			>
				<FileUp size={48} class="text-primary-500" />
				<p class="text-xl font-medium">Drop files to attach</p>
			</div>
		</div>
	{/if}

	{#if workspaceUi.errorMessage || localError}
		<div class="mx-4 mt-4 rounded-lg bg-error-50-950 p-3 text-sm text-error-700-300" role="alert">
			{localError || workspaceUi.errorMessage}
		</div>
	{/if}

	{#if !thread}
		<div class="flex flex-1 items-center justify-center text-surface-500">Opening thread…</div>
	{:else}
		<div
			class="conversation-scroll selectable-text"
			role="log"
			aria-label="Messages"
			hidden={empty}
			bind:this={scrollableElement}
			onscroll={updateScrollState}
			onscrollend={() => { jumping = false; updateScrollState(); }}
			onwheel={() => jumping = false}
			onpointerdown={() => jumping = false}
		>
			<div class="conversation-messages" use:followLatest>
				{#each thread.messages as message, index (`${message.id}-${index}`)}
					{#if message.role === 'user'}
						<ChatMessageByUser {message} {threadId} />
					{:else}
						<ChatMessageByAssistant {message} {threadId} />
					{/if}
				{/each}

				{#if thread.progress || sending}
					<PendingAssistantMessage progress={thread.progress} />
				{/if}
			</div>
		</div>

		<div class="composer-area" class:empty-thread={empty}>
			{#if empty}
				<h2>How can I help?</h2>
			{:else if showScrollDown}
				<button
					type="button"
					class="chrome-icon-button scroll-down"
					aria-label="Scroll to bottom"
					onclick={() => scrollToBottom(true)}
				>
					<ArrowDown size={18} />
				</button>
			{/if}
			<MessageComposer
				{threadId}
				disabled={sending}
				bind:this={composer}
				onSend={submitMessage}
				onError={(message) => localError = message}
			/>
		</div>
	{/if}
</section>

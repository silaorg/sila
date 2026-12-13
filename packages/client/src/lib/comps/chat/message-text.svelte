<script lang="ts">
	import { Markdown, MarkpageOptions } from '@markpage/svelte';
	import { setContext, type Component } from 'svelte';
	import { useWorkspaceUi } from '../../workspace-ui-context';
	import MessageResource, { MESSAGE_RESOURCE_URL } from './message-resource.svelte';

	let { text, threadId }: { text: string; threadId: string } = $props();
	const workspaceUi = useWorkspaceUi();
	// Markpage's registration type omits the token props it supplies.
	const resourceComponent = MessageResource as Component;
	const options = new MarkpageOptions()
		.overrideBuiltinToken('link', resourceComponent)
		.overrideBuiltinToken('image', resourceComponent);

	setContext(MESSAGE_RESOURCE_URL, (href: string) => {
		const path = href.startsWith('./') ? href.slice(2) : href;
		if (path.startsWith('assets/')) {
			return workspaceUi.getFileUrl(threadId, `workspace:${path}`);
		}
		if (path.startsWith('workspace:') || path.startsWith('thread:')) {
			return workspaceUi.getFileUrl(threadId, path);
		}
		return href;
	});
</script>

<div class="chat-message">
	<Markdown source={text} {options} />
</div>

<style>
	:global(.chat-message) {
		overflow-wrap: anywhere;
		white-space: normal;
	}

	.chat-message :global(:is(p, pre, ul, ol, blockquote, table):not(:first-child)) {
		margin-top: 0.75rem;
	}

	:global(.chat-message a) {
		text-decoration: underline;
		text-underline-offset: 0.2em;
	}

	:global(.chat-message ul) {
		list-style: disc;
		padding-left: 1.25rem;
	}

	:global(.chat-message ol) {
		list-style: decimal;
		padding-left: 1.25rem;
	}

	:global(.chat-message pre) {
		overflow-x: auto;
		border-radius: 0.5rem;
		background: color-mix(in oklab, var(--color-surface-950-50) 6%, transparent);
		padding: 0.75rem;
	}

	.chat-message :global(table) {
		display: block;
		overflow-x: auto;
		text-align: left;
	}

	.chat-message :global(:is(td, th)) {
		border-bottom: 1px solid var(--app-line);
		padding: 6px 12px;
	}

	.chat-message :global(blockquote) {
		border-left: 3px solid var(--app-line);
		padding-left: 1rem;
	}

	:global(.chat-message code) {
		font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
		font-size: 0.875em;
	}

	:global(.chat-message h1) {
		margin: 0.75rem 0;
		font-size: 1.5rem;
		font-weight: 700;
	}

	:global(.chat-message h2) {
		margin: 0.75rem 0;
		font-size: 1.25rem;
		font-weight: 700;
	}

	:global(.chat-message h3) {
		margin: 0.5rem 0;
		font-size: 1.125rem;
		font-weight: 600;
	}
</style>

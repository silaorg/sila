<script lang="ts">
	import type { ThreadMessage } from '../../api-client';
	import MessageAttachment from './message-attachment.svelte';
	import MessageText from './message-text.svelte';

	let { message, threadId }: { message: ThreadMessage; threadId: string } = $props();
</script>

<article aria-label="You" class="user-message">
	{#if message.attachments.length > 0}
		<div class="flex flex-wrap justify-end gap-2">
			{#each message.attachments as attachment (attachment.reference)}
				<MessageAttachment {attachment} {threadId} />
			{/each}
		</div>
	{/if}
	{#if message.text}
		<MessageText text={message.text} {threadId} />
	{/if}
</article>

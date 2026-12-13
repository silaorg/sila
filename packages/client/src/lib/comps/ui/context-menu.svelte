<script lang="ts">
	import { autoUpdate, computePosition, flip, offset, shift } from '@floating-ui/dom';
	import { tick, type Snippet } from 'svelte';
	import type { HTMLButtonAttributes } from 'svelte/elements';
	import { MediaQuery } from 'svelte/reactivity';
	import { TargetVisibilityMonitor } from '../../utils/visibility-monitor';
	import Modal from './modal.svelte';

	let {
		label, open = $bindable(false), point, trigger, content, onClose
	}: {
		label: string;
		open?: boolean;
		point?: { x: number; y: number; target: HTMLElement };
		trigger?: Snippet<[HTMLButtonAttributes]>;
		content: Snippet;
		onClose?: () => void;
	} = $props();

	const narrow = new MediaQuery('(max-width: 720px)');
	let root: HTMLDivElement;
	let surface = $state<HTMLElement>();
	const anchor = () => point?.target ?? root.querySelector('button');

	function close(restore = true) {
		if (restore && !narrow.current) anchor()?.focus({ preventScroll: true });
		open = false;
		onClose?.();
	}

	function items(node: HTMLElement) {
		return [...node.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)')];
	}

	$effect(() => {
		const node = surface;
		if (!open || !node) return;
		if (narrow.current) {
			void tick().then(() => node.focus({ preventScroll: true }));
			return;
		}
		const target = anchor();
		if (!target) return;
		const position = point;
		const reference = position
			? { getBoundingClientRect: () => new DOMRect(position.x, position.y, 0, 0) }
			: target;

		// Native popovers escape scrolling panes and stay above their parent dialog.
		node.showPopover();
		const stop = autoUpdate(reference, node, async () => {
			const { x, y } = await computePosition(reference, node, {
				strategy: 'fixed', placement: 'bottom-start',
				middleware: [offset(position ? 0 : 4), flip(), shift({ padding: 6, crossAxis: true })]
			});
			node.style.left = x + 'px';
			node.style.top = y + 'px';
		});
		const monitor = new TargetVisibilityMonitor(target, () => close(false));
		monitor.start();
		(items(node)[0] ?? node).focus({ preventScroll: true });
		const outside = (event: PointerEvent) => {
			if (!event.composedPath().includes(node) && !event.composedPath().includes(root)) close(false);
		};
		document.addEventListener('pointerdown', outside, true);
		return () => {
			stop();
			monitor.stop();
			document.removeEventListener('pointerdown', outside, true);
		};
	});

	function keydown(event: KeyboardEvent) {
		if (!surface) return;
		const choices = items(surface);
		const index = choices.indexOf(document.activeElement as HTMLElement);
		let next: number;
		switch (event.key) {
			case 'ArrowDown': next = (index + 1) % choices.length; break;
			case 'ArrowUp': next = index <= 0 ? choices.length - 1 : index - 1; break;
			case 'Home': next = 0; break;
			case 'End': next = choices.length - 1; break;
			case 'Tab':
			case 'Escape':
				if (narrow.current) return;
				event.preventDefault();
				event.stopPropagation();
				close();
				return;
			default: return;
		}
		event.preventDefault();
		choices[next]?.focus();
	}
</script>

{#snippet menu(sheet: boolean)}
	<div
		bind:this={surface}
		popover={sheet ? undefined : 'manual'}
		class="menu-surface"
		class:menu-sheet={sheet}
		role="menu"
		aria-label={label}
		tabindex="-1"
		onkeydown={keydown}
		onclick={(event) => {
			if ((event.target as Element).closest('[role^="menuitem"]')) close();
		}}
	>
		{@render content()}
	</div>
{/snippet}

<div class="menu-root" bind:this={root}>
	{#if trigger}
		{@render trigger({ 'aria-haspopup': 'menu', 'aria-expanded': open, onclick: () => open = !open })}
	{/if}
	{#if open}
		{#if narrow.current}
			<Modal {label} onClose={() => close()}>
				<section class="swins-window action-list">
					<header class="swins-header"><h2>{label}</h2></header>
					{@render menu(true)}
				</section>
			</Modal>
		{:else}
			{@render menu(false)}
		{/if}
	{/if}
</div>

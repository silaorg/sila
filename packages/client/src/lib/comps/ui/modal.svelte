<script lang="ts">
	import { onMount, type Snippet } from 'svelte';
	import { trapFocus } from '../../utils/trap-focus';

	let { label, fullscreen = false, onClose, children }: {
		label: string;
		fullscreen?: boolean;
		onClose: () => void;
		children: Snippet;
	} = $props();

	let dialog: HTMLDialogElement;
	type SheetGesture =
		| { phase: 'idle' }
		| { phase: 'tracking'; pointer: number; startY: number; offset: number }
		| { phase: 'settling'; offset: number };
	let gesture = $state<SheetGesture>({ phase: 'idle' });
	const offset = $derived(gesture.phase === 'idle' ? 0 : gesture.offset);
	const dragging = $derived(gesture.phase === 'tracking' && gesture.offset > 3);
	const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;

	// Only the handle and empty header space drag. Scrolling and form controls
	// keep their normal gestures, and a cancelled gesture never dismisses.
	function sheetGesture(node: HTMLElement) {
		const down = (event: PointerEvent) => {
			if ((event.target as Element).closest('dialog') !== dialog) return;
			if (fullscreen || gesture.phase !== 'idle' || event.button !== 0 || !matchMedia('(max-width: 720px)').matches) return;
			const target = event.target as HTMLElement;
			if (!target.closest('.mobile-sheet-handle, .swins-header')) return;
			if (!target.closest('.mobile-sheet-handle') && target.closest('button, input, select, a')) return;
			gesture = { phase: 'tracking', pointer: event.pointerId, startY: event.clientY, offset: 0 };
			node.setPointerCapture(event.pointerId);
		};
		const move = (event: PointerEvent) => {
			if (gesture.phase !== 'tracking' || event.pointerId !== gesture.pointer) return;
			gesture.offset = Math.max(0, event.clientY - gesture.startY);
		};
		const end = async (event: PointerEvent) => {
			if (gesture.phase !== 'tracking' || event.pointerId !== gesture.pointer) return;
			if (node.hasPointerCapture(event.pointerId)) node.releasePointerCapture(event.pointerId);
			const shouldClose = event.type === 'pointerup' && offset >= 96;
			if (shouldClose) {
				gesture = { phase: 'settling', offset };
				const animation = node.animate([
					{ translate: `0 ${offset}px` }, { translate: `0 ${node.clientHeight}px` },
				], { duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 160, fill: 'forwards' });
				try { await animation.finished; } catch { /* The dialog was removed. */ }
				if (node.isConnected) onClose();
				animation.cancel();
			}
			gesture = { phase: 'idle' };
		};
		node.addEventListener('pointerdown', down);
		node.addEventListener('pointermove', move);
		node.addEventListener('pointerup', end);
		node.addEventListener('pointercancel', end);
		return { destroy() {
			node.removeEventListener('pointerdown', down);
			node.removeEventListener('pointermove', move);
			node.removeEventListener('pointerup', end);
			node.removeEventListener('pointercancel', end);
		} };
	}

	function handleKeydown(event: KeyboardEvent): void {
		if (event.defaultPrevented) return;
		if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			onClose();
			return;
		}
		trapFocus(event);
	}

	onMount(() => {
		dialog.showModal();
		dialog.focus({ preventScroll: true });
		return () => {
			dialog.close();
			if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
		};
	});
</script>

<dialog
	bind:this={dialog}
	class="swins-layer"
	class:fullscreen
	aria-label={label}
	oncancel={(event) => { event.preventDefault(); onClose(); }}
	onkeydown={handleKeydown}
>
	<button type="button" class="app-backdrop" tabindex="-1" aria-label="Dismiss dialog" onclick={onClose}></button>
	<div class="modal-frame" class:sheet-dragging={dragging} style:--sheet-offset={`${offset}px`} use:sheetGesture>
		<div class="mobile-sheet-handle" aria-hidden="true"><span></span></div>
		{@render children()}
	</div>
</dialog>

export class TargetVisibilityMonitor {
	private stopObserving?: () => void;

	constructor(
		private readonly element: HTMLElement,
		private readonly onHidden: () => void
	) {}

	start() {
		if (this.stopObserving) return;

		const intersectionObserver = new IntersectionObserver(
			(entries) => {
				if (entries[0]?.intersectionRatio === 0) this.onHidden();
			},
			{ threshold: 0 }
		);
		let pendingFrame: number | undefined;
		const mutationObserver = new MutationObserver(() => {
			if (pendingFrame !== undefined) return;
			pendingFrame = requestAnimationFrame(() => {
				pendingFrame = undefined;
				this.checkVisibility();
			});
		});
		this.stopObserving = () => {
			intersectionObserver.takeRecords();
			intersectionObserver.disconnect();
			mutationObserver.disconnect();
			if (pendingFrame !== undefined) cancelAnimationFrame(pendingFrame);
		};
		intersectionObserver.observe(this.element);
		let current: Element | null = this.element;
		while (current) {
			mutationObserver.observe(current, {
				attributes: true,
				attributeFilter: ['style', 'class'],
				childList: true
			});
			current = current.parentElement;
		}

		this.checkVisibility();
	}

	stop() {
		this.stopObserving?.();
		this.stopObserving = undefined;
	}

	private checkVisibility() {
		if (!document.contains(this.element)) {
			this.onHidden();
			return;
		}

		const styles = window.getComputedStyle(this.element);
		const rect = this.element.getBoundingClientRect();
		if (
			styles.display === 'none'
			|| styles.visibility === 'hidden'
			|| Number.parseFloat(styles.opacity) === 0
			|| (rect.width === 0 && rect.height === 0)
		) {
			this.onHidden();
		}
	}
}

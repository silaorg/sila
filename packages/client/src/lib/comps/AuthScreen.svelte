<script lang="ts">
	import { authClient } from '../auth-client';
	import HesweAiLogo from './heswe-ai-logo.svelte';

	let mode = $state<'sign-in' | 'sign-up'>('sign-in');
	let name = $state('');
	let email = $state('');
	let password = $state('');
	let pending = $state(false);
	let message = $state('');

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		pending = true;
		message = '';
		try {
			const result =
				mode === 'sign-up'
					? await authClient.signUp.email({ name: name.trim(), email: email.trim(), password })
					: await authClient.signIn.email({ email: email.trim(), password });
			if (result.error) {
				message = result.error.message ?? 'Authentication failed.';
			}
		} catch (error) {
			message = error instanceof Error ? error.message : 'Authentication failed.';
		} finally {
			pending = false;
		}
	}
</script>

<main class="auth-screen">
	<section class="auth-content">
		<a href="https://heswe.com" class="brand-link" aria-label="Heswe AI home">
			<HesweAiLogo height={58} />
		</a>
		<h1>{mode === 'sign-in' ? 'Sign in to Heswe AI' : 'Create your account'}</h1>
		<form class="space-y-4" onsubmit={submit}>
			{#if mode === 'sign-up'}
				<label class="block">
					<span class="mb-2 block text-sm font-medium">Name</span>
					<input
						class="input w-full"
						autocomplete="name"
						required
						bind:value={name}
						placeholder="Your name"
					/>
				</label>
			{/if}
			<label class="block">
				<span class="mb-2 block text-sm font-medium">Email</span>
				<input
					class="input w-full"
					type="email"
					autocomplete="email"
					required
					bind:value={email}
					placeholder="you@company.com"
				/>
			</label>
			<label class="block">
				<span class="mb-2 block text-sm font-medium">Password</span>
				<input
					class="input w-full"
					type="password"
					autocomplete={mode === 'sign-in' ? 'current-password' : 'new-password'}
					minlength="8"
					required
					bind:value={password}
					placeholder="At least 8 characters"
				/>
			</label>

			{#if message}
				<p class="rounded-lg bg-error-50-950 p-3 text-sm text-error-700-300" role="alert">
					{message}
				</p>
			{/if}

			<button class="btn preset-filled-primary-500 w-full" type="submit" disabled={pending}>
				{pending ? 'Please wait…' : mode === 'sign-in' ? 'Sign in' : 'Create account'}
			</button>
		</form>

		<button
			class="auth-switch"
			type="button"
			onclick={() => {
				mode = mode === 'sign-in' ? 'sign-up' : 'sign-in';
				message = '';
			}}
		>
			{mode === 'sign-in'
				? 'New to Heswe AI? Create an account'
				: 'Already have an account? Sign in'}
		</button>
	</section>
</main>

<style>
	.auth-screen {
		display: grid;
		place-items: safe center;
		height: 100dvh;
		overflow: auto;
		background: var(--app-surface);
		padding: max(48px, env(safe-area-inset-top)) 24px max(32px, env(safe-area-inset-bottom));
	}

	.auth-content { width: min(340px, 100%); }
	.brand-link { display: block; width: fit-content; margin: 0 auto; }
	h1 { margin: 24px 0; text-align: center; font-size: 20px; font-weight: 600; letter-spacing: -.02em; }
	.auth-content :is(input, .btn) { min-height: 38px; border-radius: 8px; font-size: 14px; }
	.auth-switch { width: 100%; margin-top: 12px; min-height: 44px; font-size: 13px; color: var(--app-muted); }
	.auth-switch:hover { text-decoration: underline; }
	@media (max-width: 720px) {
		.auth-content :is(input, .btn) { min-height: 44px; font-size: 16px; }
	}
</style>

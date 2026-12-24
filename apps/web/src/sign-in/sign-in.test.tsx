// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SignInForm } from './sign-in-form.tsx';

const EMAIL = 'person@example.com';
const accepted = () => Response.json({ ok: true }, { status: 202 });

function stubApi(respond: () => Promise<Response> = async () => accepted()) {
  const fetchMock = vi.fn((_input: unknown, _init?: RequestInit) => respond());
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const field = () => screen.getByLabelText<HTMLInputElement>('Email address');
const button = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Send sign-in link' });
const checkYourEmail = () => screen.findByRole('heading', { name: 'Check your email' });

async function submit(email: string) {
  const user = userEvent.setup();
  await user.clear(field());
  if (email) await user.type(field(), email);
  await user.click(button());
}

describe('watch-dashboard', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('AC-4: sends 1 POST with the email, and a 202 replaces the form', async () => {
    const fetchMock = stubApi();
    render(<SignInForm />);
    expect([field().type, field().getAttribute('autocomplete')]).toEqual(['email', 'email']);

    await submit(EMAIL);

    const heading = await checkYourEmail();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect([url, init?.method]).toEqual(['/auth/sign-in', 'POST']);
    expect(new Headers(init?.headers).get('content-type')).toBe('application/json');
    expect(JSON.parse(init?.body as string)).toEqual({ email: EMAIL });
    expect(screen.queryByLabelText('Email address')).toBeNull();
    expect(document.activeElement).toBe(heading);
    expect(document.body.textContent).toContain(EMAIL);
    expect(document.body.textContent).toMatch(/works once/);
    expect(document.body.textContent).toMatch(/expires in 15 minutes/);
  });

  it('AC-4: "Use another address" brings back an empty, focused field', async () => {
    stubApi();
    render(<SignInForm />);
    await submit(EMAIL);
    await checkYourEmail();

    await userEvent.click(screen.getByRole('button', { name: 'Use another address' }));

    expect(field().value).toBe('');
    expect(document.activeElement).toBe(field());
    expect(screen.queryByRole('heading', { name: 'Check your email' })).toBeNull();
  });

  it('AC-4: while sending, a second submit sends nothing and the button keeps focus', async () => {
    const answer = Promise.withResolvers<Response>();
    const fetchMock = stubApi(() => answer.promise);
    render(<SignInForm />);

    await submit(EMAIL);
    await userEvent.click(button());
    await userEvent.type(field(), '{Enter}');
    button().focus();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(button().getAttribute('aria-disabled')).toBe('true');
    expect(button().disabled).toBe(false);
    expect(document.activeElement).toBe(button());

    answer.resolve(accepted());
    await checkYourEmail();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each(['', 'not-an-email', 'person@localhost'])(
    'AC-4: the invalid address "%s" sends nothing and is explained on the field',
    async (email) => {
      const fetchMock = stubApi();
      render(<SignInForm />);

      await submit(email);

      await waitFor(() => expect(field().getAttribute('aria-invalid')).toBe('true'));
      const described = (field().getAttribute('aria-describedby') ?? '')
        .split(' ')
        .map((id) => document.getElementById(id)?.textContent ?? '')
        .join(' ');
      expect(described).toContain('Enter a valid email address.');
      expect(document.activeElement).toBe(field());
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  const wait = 'Too many sign-in attempts. Wait a minute and try again.';
  const unsent = /^We couldn’t send the link\. Try again\.$/;
  it.each([
    ['answers 429', async () => new Response(null, { status: 429 }), wait],
    ['answers 500', async () => new Response(null, { status: 500 }), unsent],
    ['answers 400', async () => new Response(null, { status: 400 }), unsent],
    ['cannot be reached', async () => Promise.reject(new TypeError('fetch failed')), unsent],
  ])(
    'AC-5: when the API %s, says so, keeps the address and can be sent again',
    async (_case, respond, message) => {
      const fetchMock = stubApi(respond);
      render(<SignInForm />);

      await submit(EMAIL);

      const alert = await screen.findByRole('alert');
      expect(alert.textContent).toMatch(message);
      expect(field().value).toBe(EMAIL);
      expect(screen.queryByRole('heading', { name: 'Check your email' })).toBeNull();

      const retry = Promise.withResolvers<Response>();
      fetchMock.mockImplementation(() => retry.promise);
      await userEvent.click(button());

      expect(fetchMock).toHaveBeenCalledTimes(2);
      await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
      retry.resolve(accepted());
      await checkYourEmail();
    },
  );
});

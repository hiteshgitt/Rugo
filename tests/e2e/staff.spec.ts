import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { appUrl } from '../support/database';
import { totp } from '../support/totp';

const EMAIL = 'e2e@example.test';
let password = '';

test.beforeAll(() => {
  const out = execFileSync('pnpm', ['--silent', 'staff:create', EMAIL, 'operator', 'E2E Operator'], {
    env: { ...process.env, DATABASE_URL: appUrl('rugo_e2e') },
    encoding: 'utf8',
  });
  password = /password: (\S+)/.exec(out)?.[1] ?? '';
  expect(password).not.toBe('');
});

async function submitPassword(page: Page, value: string) {
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Password').fill(value);
  await page.getByRole('button', { name: 'Continue' }).click();
}

test('home page is honest about availability and sets security headers', async ({ page }) => {
  const response = await page.goto('/');
  await expect(page.getByText('not taking requests yet')).toBeVisible();
  expect(response?.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(response?.headers()['x-powered-by']).toBeUndefined();
});

test('staff must enrol in MFA, then sign in with it', async ({ page }) => {
  await page.goto('/staff');
  await expect(page).toHaveURL(/sign-in/);
  await submitPassword(page, 'wrong-password-123');
  await expect(page.getByText(/invalid/i)).toBeVisible();

  await submitPassword(page, password);
  await expect(page).toHaveURL(/setup-mfa/);
  await page.goto('/staff');
  await expect(page).toHaveURL(/setup-mfa/);

  await page.getByLabel('Confirm your password').fill(password);
  await page.getByRole('button', { name: 'Continue' }).click();
  const secret = (await page.getByTestId('totp-secret').textContent()) ?? '';
  await page.getByLabel('6-digit code').fill(totp(secret));
  await page.getByRole('button', { name: 'Finish setup' }).click();
  await expect(page.getByRole('heading', { name: 'Operator console' })).toBeVisible();

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/sign-in/);
  await submitPassword(page, password);
  await page.getByLabel('6-digit code').fill(totp(secret));
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('E2E Operator (operator)')).toBeVisible();
});

test('staff pages fit a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/staff/sign-in');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
});

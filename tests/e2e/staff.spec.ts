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

test('staff must enrol in MFA, then sign in and work a request', async ({ browser, page }) => {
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
  await expect(page.getByRole('heading', { name: 'Open requests' })).toBeVisible();

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/sign-in/);
  await submitPassword(page, password);
  await page.getByLabel('6-digit code').fill(totp(secret));
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('E2E Operator (operator)')).toBeVisible();

  // Intake to simulated contact, then the customer's view.
  await page.getByRole('link', { name: 'New request' }).click();
  await page.getByLabel('Customer mobile number').fill('9876501234');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Consent notice version read out').fill('draft-1');
  await page.getByLabel(/Evidence reference/).fill('call:e2e');
  await page.getByLabel(/may store their details/).check();
  await page.getByLabel(/may contact providers/).check();
  await page.getByLabel('Description').fill('Not cooling at all');
  await page.getByLabel('Locality').fill('Baner');
  await page.getByLabel('PIN code').fill('411045');
  await page.getByLabel('Preferred time').fill('Friday morning');
  await page.getByRole('button', { name: 'Create request' }).click();
  await expect(page.getByRole('heading', { name: /RG-/ })).toBeVisible();
  await page.getByRole('button', { name: 'Mark ready' }).click();
  await page.getByLabel('Approval evidence reference').fill('call:e2e');
  await page.getByRole('button', { name: 'Customer approved' }).click();
  await page.getByRole('button', { name: 'Start finding providers' }).click();
  await page.getByRole('button', { name: 'Find providers' }).click();
  const provider = page.getByRole('region', { name: 'Simulated Provider One' });
  await expect(provider.getByText('Simulated, not a real business')).toBeVisible();
  await expect(provider.getByText('Found, not contacted')).toBeVisible();
  await provider.getByRole('button', { name: 'Record simulated attempt' }).click();
  // Nothing is preselected, so a stray click records nothing.
  await expect(provider.getByText('Found, not contacted')).toBeVisible();
  await provider.getByLabel('Contact result').selectOption('reached');
  await provider.getByRole('button', { name: 'Record simulated attempt' }).click();
  await expect(provider.getByText('Simulated contact only')).toBeVisible();

  // Quote, customer approval, provider confirmation.
  const soon = (hours: number) => new Date(Date.now() + (hours + 5.5) * 3_600_000).toISOString().slice(0, 16);
  await page.getByLabel('Contact this quote came from').selectOption({ index: 1 });
  await page.getByLabel('Total price (₹)').fill('499');
  await page.getByLabel('What it includes').fill('Visit and check');
  await page.getByLabel('Availability').fill('Friday');
  await page.getByLabel('Warranty').fill('30 days');
  await page.getByLabel('Cancellation terms').fill('Free');
  await page.getByLabel('Quote valid until (IST)').fill(soon(10));
  await page.getByRole('button', { name: 'Save quote' }).click();
  await expect(page.getByText(/Simulated Provider One: ₹499.00/)).toBeVisible();
  await page.getByRole('button', { name: 'Options ready' }).click();
  await page.getByRole('button', { name: 'Create approval link' }).click();
  const approvalUrl = (await page.getByTestId('approval-link').getAttribute('href')) ?? '';
  const buyer = await browser.newPage({ viewport: { width: 320, height: 640 } });
  await buyer.goto(approvalUrl);
  await expect(buyer.getByText('Simulated, not a real business')).toBeVisible();
  expect(await buyer.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
  await buyer.getByRole('radio').check();
  await buyer.getByLabel(/Last 4 digits/).fill('0000');
  await buyer.getByRole('checkbox').check();
  await buyer.getByRole('button', { name: 'Approve' }).click();
  await expect(buyer.getByText('Those digits do not match')).toBeVisible();
  await buyer.getByLabel(/Last 4 digits/).fill('1234');
  await buyer.getByRole('button', { name: 'Approve' }).click();
  await expect(buyer.getByText('It is booked only after the provider confirms')).toBeVisible();
  await buyer.close();
  await page.reload();
  await provider.getByLabel('Contact result').selectOption('reached');
  await provider.getByRole('button', { name: 'Record simulated attempt' }).click();
  await expect(provider.getByRole('listitem')).toHaveCount(2);
  await page.getByLabel('Contact that confirmed it').selectOption({ index: 1 });
  await page.getByLabel('Total the provider confirmed (₹)').fill('499');
  await page.getByLabel('Appointment start (IST)').fill(soon(4));
  await page.getByLabel('Appointment end (IST)').fill(soon(6));
  await page.getByRole('button', { name: 'Confirm booking' }).click();
  await expect(page.getByRole('heading', { name: /Fulfilling/ })).toBeVisible();

  await page.setViewportSize({ width: 320, height: 640 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);

  await page.getByRole('button', { name: 'Create customer status link' }).click();
  const href = await page.getByRole('status').getByRole('link').getAttribute('href');
  const visitor = await browser.newPage();
  await visitor.goto(href ?? '');
  await expect(visitor.getByText('The provider confirmed your appointment.')).toBeVisible();
  await expect(visitor.getByText('Providers spoken to: 0.')).toBeVisible();
  await expect(visitor.getByText('Simulated booking. No real provider is involved.')).toBeVisible();
  await visitor.close();
});

test('staff pages fit a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/staff/sign-in');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
});

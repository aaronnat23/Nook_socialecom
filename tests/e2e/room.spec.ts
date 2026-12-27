import { test, expect } from '@playwright/test';

test('a visitor builds a room to size and tries a product in it at its real size', async ({
  page,
}, info) => {
  await page.goto('/me/room');
  await page.getByRole('button', { name: /^Rectangle/ }).click();
  await page.getByLabel('Width in metres').fill('3.4');
  await page.getByLabel('Width in metres').press('Enter');
  await page.getByLabel('Length in metres').fill('4.5');
  await page.getByLabel('Length in metres').press('Enter');
  await expect(page.getByRole('img', { name: /Floor plan, 3\.40 m by 4\.50 m/ })).toBeVisible();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByRole('radio', { name: /Olive branch/ }).click();
  await page.getByRole('button', { name: 'Open the door' }).click();
  await expect(page.getByRole('heading', { name: 'Olive branch', level: 1 })).toBeVisible();
  await expect(page.getByText('3.4 × 4.5 m')).toBeVisible();

  await page.goto('/product/spring-bud-vase-pair');
  await page.getByRole('link', { name: /See it in your room/ }).click();
  const panel = page.getByRole('complementary', { name: 'Spring bud vase pair' });
  await expect(panel).toContainText('32 × 42 × 16 cm');
  await expect(panel).toContainText('Fits nicely here');
  await panel.getByRole('button', { name: 'Pair only' }).click();
  await expect(panel).toContainText('24 × 42 × 12 cm');
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  ).toBeTruthy();
  await page.screenshot({ path: `artifacts/room-${info.project.name}-tested.png` });

  // It is still there, at the same size, after coming back.
  await page.reload();
  await page.getByRole('button', { name: /^In this room/ }).click();
  await page
    .getByRole('complementary')
    .getByRole('button', { name: 'Spring bud vase pair' })
    .click();
  await expect(panel).toContainText('24 × 42 × 12 cm');
});

test('a signed-in room is saved to the account', async ({ page, browser }) => {
  const login = async (p: typeof page) => {
    await p.goto('/me');
    await p.getByRole('button', { name: 'Open your space', exact: true }).click();
    await p.getByRole('button', { name: 'Continue as demo shop owner' }).click();
    await expect(p.getByRole('heading', { name: 'Studio Hening', level: 1 })).toBeVisible();
  };
  await login(page);
  await page.goto('/me/room?template=vinyl');
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByRole('button', { name: 'Open the door' }).click();
  const name = `Room ${Date.now() % 100000}`;
  await page.getByRole('button', { name: 'Change the room' }).click();
  await page.getByLabel('Its name').fill(name);
  await page.waitForResponse(
    (r) => r.url().endsWith('/me/room') && r.request().method() === 'PUT' && r.ok(),
  );
  const other = await browser.newContext({ baseURL: 'http://127.0.0.1:3000' });
  const second = await other.newPage();
  await login(second);
  await second.goto('/me/room');
  await expect(second.getByRole('heading', { name, level: 1 })).toBeVisible();
  await other.close();
});

test('a shop sets a product’s real size and shoppers see it', async ({ page }, info) => {
  await page.goto('/me');
  await page.getByRole('button', { name: 'Open your space', exact: true }).click();
  await page.getByRole('button', { name: 'Continue as demo shop owner' }).click();
  await expect(page.getByRole('heading', { name: 'Studio Hening', level: 1 })).toBeVisible();
  await page.goto('/me/products');
  await page.getByRole('button', { name: /^Reading floor lamp/ }).click();
  const name = await page.getByLabel('Product name').inputValue();
  const width = info.project.name === 'mobile' ? '41.5' : '40.5';
  await page.getByLabel('Width (cm)').fill(width);
  await page.getByRole('button', { name: 'Save product' }).click();
  await expect(page.getByRole('button', { name: 'Save product' })).toHaveCount(0);
  await page.goto(`/search?q=${encodeURIComponent(name)}`);
  await page.getByRole('link', { name }).first().click();
  await expect(page.getByRole('link', { name: /See it in your room/ })).toContainText(`${width} ×`);
});

import { test, expect } from '@playwright/test';

const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';

test('halaman Privacy/Terms menampilkan LanguageSwitcher dan hanya satu bahasa', async ({ page }) => {
  for (const path of ['/privacy', '/terms']) {
    await page.goto(`${BASE_URL}${path}`, { waitUntil: 'load' });
    // LanguageSwitcher tersedia di halaman legal
    const switcher = page.locator('header .language-switcher').first();
    await expect(switcher).toBeVisible();

    if (path === '/privacy') {
      // Default ID: teks Inggris khas tidak tampil
      await expect(page.locator('main')).toContainText('Kebijakan Privasi');
      await expect(page.locator('main')).not.toContainText('Privacy Policy');
      await expect(page.locator('main')).not.toContainText('Data controller and scope');
      // Toggle ke EN
      await switcher.click({ force: true });
      await expect(page.locator('main')).toContainText('Privacy Policy');
      await expect(page.locator('main')).not.toContainText('Kebijakan Privasi');
      await expect(page.locator('main')).not.toContainText('Pengendali data dan ruang lingkup');
      // Kembali ke ID
      await switcher.click({ force: true });
      await expect(page.locator('main')).toContainText('Kebijakan Privasi');
    } else {
      await expect(page.locator('main')).toContainText('Ketentuan Layanan');
      await expect(page.locator('main')).not.toContainText('Terms of Service');
      await switcher.click({ force: true });
      await expect(page.locator('main')).toContainText('Terms of Service');
      await expect(page.locator('main')).not.toContainText('Ketentuan Layanan');
      await switcher.click({ force: true });
      await expect(page.locator('main')).toContainText('Ketentuan Layanan');
    }
  }
});

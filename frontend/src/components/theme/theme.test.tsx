import { hydrateRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { themeScript } from './theme-script';
import { ThemeBoundary } from './theme';

function runThemeScript() {
  new Function(themeScript)();
}

function observeThemeWrites() {
  const writes: string[] = [];
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.attributeName === 'data-theme') {
        writes.push(document.documentElement.getAttribute('data-theme') ?? '');
      }
    }
  });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return {
    writes,
    flush() {
      for (const record of observer.takeRecords()) {
        if (record.attributeName === 'data-theme') {
          writes.push(document.documentElement.getAttribute('data-theme') ?? '');
        }
      }
    },
    disconnect() {
      observer.disconnect();
    },
  };
}

describe('ThemeBoundary hydration', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    document.documentElement.removeAttribute('data-theme');
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('keeps the pre-paint system dark theme while hydrating', async () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockReturnValue({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }),
    );
    runThemeScript();
    expect(document.documentElement.dataset.theme).toBe('dark');

    const observed = observeThemeWrites();
    const html = renderToStaticMarkup(
      <ThemeBoundary>
        <span>content</span>
      </ThemeBoundary>,
    );
    const container = document.createElement('div');
    container.innerHTML = html;
    document.body.append(container);

    const root = hydrateRoot(
      container,
      <ThemeBoundary>
        <span>content</span>
      </ThemeBoundary>,
      { onRecoverableError: () => undefined },
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    observed.flush();
    observed.disconnect();

    expect(observed.writes).toEqual([]);
    expect(document.documentElement.dataset.theme).toBe('dark');

    root.unmount();
    container.remove();
  });
});

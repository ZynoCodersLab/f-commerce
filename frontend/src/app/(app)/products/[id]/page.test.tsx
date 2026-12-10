import { screen, waitFor, within } from '@testing-library/react';
import { render } from '@/test-utils/render';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CategoryDto, ProductDto } from '@f-commerce/contracts';

import { ThemeBoundary } from '@/components/theme/theme';
import { setAuth } from '@/lib/auth-client';

const pushMock = vi.fn();
const replaceMock = vi.fn();
vi.mock('next/navigation', () => ({
  usePathname: () => '/products/product-1',
  useRouter: () => ({ replace: replaceMock, push: pushMock }),
  useParams: () => ({ id: 'product-1' }),
}));

import ProductDetailPage from './page';

const category: CategoryDto = {
  id: 'cat-1',
  name: 'Tops',
  description: 'Shirts and blouses',
  version: 1,
  createdAt: '2026-10-18T10:00:00.000Z',
  updatedAt: '2026-10-18T10:00:00.000Z',
};

const variantImage = 'https://res.cloudinary.com/demo/image/upload/variant.png';

function makeProduct(overrides: Partial<ProductDto> = {}): ProductDto {
  return {
    id: 'product-1',
    name: 'Oxford shirt',
    description: 'A crisp cotton shirt',
    categoryId: category.id,
    categoryName: category.name,
    sku: 'SHIRT-1',
    price: 1200,
    cost: 700,
    stockCount: 0,
    lowStockThreshold: 5,
    availableStock: 3,
    stockStatus: 'lowStock',
    images: ['https://res.cloudinary.com/demo/image/upload/main.png'],
    options: [{ name: 'Size', values: ['S', 'M'] }],
    variants: [
      {
        id: 'variant-s',
        combination: { Size: 'S' },
        sku: 'SHIRT-S',
        price: null,
        cost: null,
        stockCount: 2,
        imageUrl: variantImage,
        stockStatus: 'lowStock',
        archivedAt: null,
        hasOrders: false,
      },
      {
        id: 'variant-m',
        combination: { Size: 'M' },
        sku: 'SHIRT-M',
        price: 1500,
        cost: 800,
        stockCount: 1,
        imageUrl: null,
        stockStatus: 'lowStock',
        archivedAt: null,
        hasOrders: false,
      },
    ],
    setAsideVariants: [],
    isArchived: false,
    archivedAt: null,
    version: 1,
    createdAt: '2026-10-18T10:00:00.000Z',
    updatedAt: '2026-10-18T10:00:00.000Z',
    ...overrides,
  };
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function noContentResponse(): Response {
  return new Response(null, { status: 204 });
}

type HandlerResult = Response | Promise<Response> | undefined;

function installFetch(
  handler: (url: string, init?: RequestInit) => HandlerResult,
): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) =>
    Promise.resolve(
      handler(String(input), init) ??
        jsonResponse(404, { error: 'NOT_FOUND', message: 'Not found' }),
    ),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function standardMetadata() {
  return (url: string): Response | undefined => {
    if (url === '/api/categories') {
      return jsonResponse(200, { success: true, data: [category] });
    }
    if (url === '/api/business/me') {
      return jsonResponse(200, { success: true, data: { currency: 'BDT' } });
    }
    return undefined;
  };
}

function renderPage() {
  return render(
    <ThemeBoundary>
      <ProductDetailPage />
    </ThemeBoundary>,
  );
}

describe('ProductDetailPage', () => {
  beforeEach(() => {
    pushMock.mockReset();
    replaceMock.mockReset();
    setAuth({ accessToken: 'tok', businessId: 'biz-1' });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders the product, stock, price, and variant images', async () => {
    const metadata = standardMetadata();
    installFetch((url) => {
      if (url === '/api/products/product-1') {
        return jsonResponse(200, { success: true, data: makeProduct() });
      }
      return metadata(url);
    });

    renderPage();

    expect(await screen.findByRole('heading', { name: 'Oxford shirt' })).toBeVisible();
    expect(screen.getAllByText('Low stock').length).toBeGreaterThan(0);
    expect(screen.getAllByText('1,200 BDT').length).toBeGreaterThan(0);
    expect(screen.getByText('A crisp cotton shirt')).toBeVisible();
    expect(screen.getByRole('img', { name: 'Oxford shirt image 1' })).toBeVisible();
    expect(screen.getAllByRole('img', { name: 'Oxford shirt, S' }).length).toBeGreaterThan(0);
  });

  it('removes a variant image by sending null for that variant', async () => {
    const user = userEvent.setup();
    let current = makeProduct();
    const fetchMock = installFetch((url, init) => {
      if (url === '/api/products/product-1' && init?.method === 'PATCH') {
        current = makeProduct({
          version: 2,
          variants: current.variants.map((variant, index) => ({
            ...variant,
            imageUrl: index === 0 ? null : variant.imageUrl,
          })),
        });
        return jsonResponse(200, { success: true, data: current });
      }
      if (url === '/api/products/product-1') {
        return jsonResponse(200, { success: true, data: current });
      }
      return standardMetadata()(url);
    });

    renderPage();
    await screen.findByRole('heading', { name: 'Oxford shirt' });

    await user.click(screen.getAllByRole('button', { name: 'Remove image for S' })[0]);

    expect(await screen.findByText('Variant image removed')).toBeVisible();
    const patch = fetchMock.mock.calls.find(
      ([input, init]) =>
        String(input) === '/api/products/product-1' &&
        (init as RequestInit | undefined)?.method === 'PATCH',
    );
    expect(patch).toBeDefined();
    const body = JSON.parse(String((patch?.[1] as RequestInit).body)) as {
      version: number;
      variants: { imageUrl?: string | null }[];
    };
    expect(body.version).toBe(1);
    expect(body.variants[0]?.imageUrl).toBeNull();
    expect(body.variants[1]?.imageUrl).toBeUndefined();
    expect(screen.queryAllByRole('button', { name: 'Remove image for S' })).toHaveLength(0);
  });

  it('restores an archived product with its version', async () => {
    const user = userEvent.setup();
    let current = makeProduct({
      isArchived: true,
      archivedAt: '2026-10-19T10:00:00.000Z',
      version: 2,
    });
    const fetchMock = installFetch((url, init) => {
      if (url === '/api/products/product-1/restore' && init?.method === 'POST') {
        current = makeProduct({ version: 3 });
        return jsonResponse(200, { success: true, data: current });
      }
      if (url === '/api/products/product-1') {
        return jsonResponse(200, { success: true, data: current });
      }
      return standardMetadata()(url);
    });

    renderPage();

    await screen.findByRole('heading', { name: 'Oxford shirt' });
    expect(screen.getByRole('button', { name: 'Restore product' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Edit product' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Restore product' }));

    expect(await screen.findByText('Product restored')).toBeVisible();
    expect(await screen.findByRole('button', { name: 'Edit product' })).toBeVisible();

    const restoreCall = fetchMock.mock.calls.find(([input]) => String(input).endsWith('/restore'));
    expect(restoreCall).toBeDefined();
    expect(JSON.parse(String((restoreCall?.[1] as RequestInit).body))).toEqual({ version: 2 });
  });

  it('archives a live product and shows the archived actions', async () => {
    const user = userEvent.setup();
    let current = makeProduct();
    const fetchMock = installFetch((url, init) => {
      if (url === '/api/products/product-1/archive' && init?.method === 'POST') {
        current = makeProduct({
          isArchived: true,
          archivedAt: '2026-10-19T10:00:00.000Z',
          version: 2,
        });
        return jsonResponse(200, { success: true, data: current });
      }
      if (url === '/api/products/product-1') {
        return jsonResponse(200, { success: true, data: current });
      }
      return standardMetadata()(url);
    });

    renderPage();

    await screen.findByRole('heading', { name: 'Oxford shirt' });
    await user.click(screen.getByRole('button', { name: 'Archive product' }));

    expect(await screen.findByText('Product archived')).toBeVisible();
    expect(await screen.findByRole('button', { name: 'Restore product' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Delete product' })).toBeVisible();

    const archiveCall = fetchMock.mock.calls.find(([input]) => String(input).endsWith('/archive'));
    expect(JSON.parse(String((archiveCall?.[1] as RequestInit).body))).toEqual({ version: 1 });
  });

  it('keeps variant image URLs when an edit saves the matrix', async () => {
    const user = userEvent.setup();
    const current = makeProduct();
    const fetchMock = installFetch((url, init) => {
      if (url === '/api/products/product-1' && init?.method === 'PATCH') {
        return jsonResponse(200, { success: true, data: current });
      }
      if (url === '/api/products/product-1') {
        return jsonResponse(200, { success: true, data: current });
      }
      return standardMetadata()(url);
    });

    renderPage();

    await screen.findByRole('heading', { name: 'Oxford shirt' });
    await user.click(screen.getByRole('button', { name: 'Edit product' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit product' });
    await within(dialog).findByRole('option', { name: 'Tops' });
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText('Product updated')).toBeVisible();

    const patchCall = fetchMock.mock.calls.find(
      ([input, init]) =>
        String(input) === '/api/products/product-1' &&
        (init as RequestInit | undefined)?.method === 'PATCH',
    );
    expect(patchCall).toBeDefined();
    const body = JSON.parse(String((patchCall?.[1] as RequestInit).body)) as {
      version: number;
      variants: { imageUrl?: string; combination: Record<string, string> }[];
    };
    expect(body.version).toBe(1);
    expect(body.variants[0].combination).toEqual({ Size: 'S' });
    expect(body.variants[0].imageUrl).toBe(variantImage);
    expect(body.variants[1].imageUrl).toBeUndefined();
  });

  it('shows a not-found state for a missing product', async () => {
    installFetch((url) => {
      if (url === '/api/products/product-1') {
        return jsonResponse(404, { error: 'PRODUCT_NOT_FOUND', message: 'Product not found' });
      }
      return standardMetadata()(url);
    });

    renderPage();

    expect(await screen.findByText('Product not found')).toBeVisible();
    expect(screen.getByRole('link', { name: /back to products/i })).toHaveAttribute(
      'href',
      '/products',
    );
  });

  it('deletes an archived product and returns to the catalog', async () => {
    const user = userEvent.setup();
    const deleted = makeProduct({
      isArchived: true,
      archivedAt: '2026-10-19T10:00:00.000Z',
      version: 2,
    });
    const fetchMock = installFetch((url, init) => {
      if (url === '/api/products/product-1' && init?.method === 'DELETE') {
        return noContentResponse();
      }
      if (url === '/api/products/product-1') {
        return jsonResponse(200, { success: true, data: deleted });
      }
      return standardMetadata()(url);
    });

    renderPage();

    await screen.findByRole('heading', { name: 'Oxford shirt' });
    await user.click(screen.getByRole('button', { name: 'Delete product' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete product?' });
    await user.click(within(dialog).getByRole('button', { name: 'Delete permanently' }));

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith('/products'));

    const deleteCall = fetchMock.mock.calls.find(
      ([input, init]) =>
        String(input) === '/api/products/product-1' &&
        (init as RequestInit | undefined)?.method === 'DELETE',
    );
    expect(JSON.parse(String((deleteCall?.[1] as RequestInit).body))).toEqual({ version: 2 });
  });

  it('reloads after a timed-out archive to confirm the change', async () => {
    const user = userEvent.setup();
    let current = makeProduct();
    installFetch((url, init) => {
      if (url === '/api/products/product-1/archive' && init?.method === 'POST') {
        current = makeProduct({
          isArchived: true,
          archivedAt: '2026-10-19T10:00:00.000Z',
          version: 2,
        });
        return Promise.reject(new DOMException('Request timed out', 'TimeoutError'));
      }
      if (url === '/api/products/product-1') {
        return jsonResponse(200, { success: true, data: current });
      }
      return standardMetadata()(url);
    });

    renderPage();

    await screen.findByRole('heading', { name: 'Oxford shirt' });
    await user.click(screen.getByRole('button', { name: 'Archive product' }));

    expect(await screen.findByText(/timed out/i)).toBeVisible();
    expect(await screen.findByRole('button', { name: 'Restore product' })).toBeVisible();
  });

  // covers spec 0011 AC-12, AC-15, AC-19: archive/restore variant buttons, LAST_ACTIVE_VARIANT, and accessible names
  it('archives and restores a variant, updates header count, and surfaces LAST_ACTIVE_VARIANT', async () => {
    const user = userEvent.setup();
    let current = makeProduct();
    const fetchMock = installFetch((url, init) => {
      if (url === '/api/products/product-1/variants/variant-s/archive' && init?.method === 'POST') {
        current = makeProduct({
          version: 2,
          availableStock: 1,
          variants: [
            { ...current.variants[0], archivedAt: '2026-10-25T10:00:00.000Z' },
            current.variants[1],
          ],
        });
        return jsonResponse(200, { success: true, data: current });
      }
      if (url === '/api/products/product-1/variants/variant-m/archive' && init?.method === 'POST') {
        return jsonResponse(409, {
          error: 'LAST_ACTIVE_VARIANT',
          message: 'Cannot archive the last active variant. Archive the product instead',
        });
      }
      if (url === '/api/products/product-1/variants/variant-s/restore' && init?.method === 'POST') {
        current = makeProduct({ version: 3 });
        return jsonResponse(200, { success: true, data: current });
      }
      if (url === '/api/products/product-1') {
        return jsonResponse(200, { success: true, data: current });
      }
      return standardMetadata()(url);
    });

    renderPage();
    await screen.findByRole('heading', { name: 'Oxford shirt' });
    expect(screen.getByText('2 variants')).toBeVisible();

    await user.click(screen.getAllByRole('button', { name: 'Archive S' })[0]);
    expect(await screen.findByText('Variant archived')).toBeVisible();
    expect(screen.getByText('1 variant · 1 archived')).toBeVisible();
    expect(screen.getAllByText('Archived').length).toBeGreaterThan(0);

    // Trying to archive M hits LAST_ACTIVE_VARIANT without reloading
    await user.click(screen.getAllByRole('button', { name: 'Archive M' })[0]);
    expect(
      await screen.findByText(
        'Cannot archive the last active variant. Archive the product instead',
      ),
    ).toBeVisible();

    // Restore S
    await user.click(screen.getAllByRole('button', { name: 'Restore S' })[0]);
    expect(await screen.findByText('Variant restored')).toBeVisible();
    expect(screen.getByText('2 variants')).toBeVisible();

    const archiveCall = fetchMock.mock.calls.find(([input]) =>
      String(input).endsWith('/variants/variant-s/archive'),
    );
    expect(JSON.parse(String((archiveCall?.[1] as RequestInit).body))).toEqual({ version: 1 });
  });

  // covers spec 0011 AC-13, AC-19: collapsible Set aside variants section with aria-expanded and aria-describedby hint
  it('renders a collapsed Set aside variants section with timezone date and disabled Restore tied to its hint', async () => {
    const user = userEvent.setup();
    const withSetAside = makeProduct({
      options: [{ name: 'Size', values: ['S', 'M'] }],
      setAsideVariants: [
        {
          id: 'variant-xl',
          combination: { Size: 'XL' },
          sku: 'SHIRT-XL',
          price: 1600,
          cost: 800,
          stockCount: 4,
          imageUrl: null,
          stockStatus: 'lowStock',
          archivedAt: '2026-10-25T20:00:00.000Z',
          hasOrders: true,
        },
      ],
    });
    installFetch((url) => {
      if (url === '/api/products/product-1') {
        return jsonResponse(200, { success: true, data: withSetAside });
      }
      if (url === '/api/business/me') {
        return jsonResponse(200, {
          success: true,
          data: { currency: 'BDT', timezone: 'Asia/Dhaka' },
        });
      }
      if (url === '/api/categories') {
        return jsonResponse(200, { success: true, data: [category] });
      }
      return undefined;
    });

    renderPage();
    await screen.findByRole('heading', { name: 'Oxford shirt' });
    expect(screen.getByText('2 variants · 1 archived')).toBeVisible();

    const toggle = screen.getByRole('button', { name: /Set aside variants \(1\)/i });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('SHIRT-XL')).not.toBeInTheDocument();

    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(/SHIRT-XL/)).toBeVisible();
    // 2026-10-25T20:00:00Z is Oct 26, 2026 in Asia/Dhaka
    expect(screen.getByText(/Oct 26, 2026/)).toBeVisible();

    const restoreBtn = screen.getByRole('button', { name: 'Restore XL' });
    expect(restoreBtn).toBeDisabled();
    const hintId = restoreBtn.getAttribute('aria-describedby');
    expect(hintId).toBeTruthy();
    expect(document.getElementById(hintId!)).toHaveTextContent('Add XL back to Size first');
  });

  // covers spec 0011 AC-14: edit sheet shows dropped-variant warning and read-only returning set-aside row
  it('shows the dropped-variant warning and read-only returning set-aside row in the edit form', async () => {
    const user = userEvent.setup();
    const prod = makeProduct({
      variants: [
        { ...makeProduct().variants[0], hasOrders: true },
        { ...makeProduct().variants[1], hasOrders: false },
      ],
      setAsideVariants: [
        {
          id: 'variant-xl',
          combination: { Size: 'XL' },
          sku: 'SHIRT-XL',
          price: 1600,
          cost: 800,
          stockCount: 7,
          imageUrl: null,
          stockStatus: 'inStock',
          archivedAt: '2026-10-25T10:00:00.000Z',
          hasOrders: true,
        },
      ],
    });
    installFetch((url) => {
      if (url === '/api/products/product-1') {
        return jsonResponse(200, { success: true, data: prod });
      }
      return standardMetadata()(url);
    });

    renderPage();
    await screen.findByRole('heading', { name: 'Oxford shirt' });
    await user.click(screen.getByRole('button', { name: 'Edit product' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit product' });

    const valuesInput = within(dialog).getByLabelText('Values');
    await user.clear(valuesInput);
    await user.type(valuesInput, 'XL');

    expect(
      within(dialog).getByText('1 variant with past orders will be set aside, 1 will be deleted'),
    ).toBeVisible();
    expect(
      within(dialog).getByText('Comes back archived with its saved SKU and stock'),
    ).toBeVisible();
    const returningSku = within(dialog).getByLabelText('Variant SKU');
    expect(returningSku).toHaveValue('SHIRT-XL');
    expect(returningSku).toBeDisabled();
    expect(returningSku).toHaveAttribute('readonly');
    const returningStock = within(dialog).getAllByLabelText('Stock count')[1];
    expect(returningStock).toHaveValue(7);
    expect(returningStock).toBeDisabled();
    expect(returningStock).toHaveAttribute('readonly');
    const returningPrice = within(dialog).getByLabelText('Price override');
    expect(returningPrice).toHaveValue(1600);
    expect(returningPrice).toBeDisabled();
    expect(returningPrice).toHaveAttribute('readonly');
    const returningCost = within(dialog).getByLabelText('Cost override');
    expect(returningCost).toHaveValue(800);
    expect(returningCost).toBeDisabled();
    expect(returningCost).toHaveAttribute('readonly');
  });

  // covers spec 0011 AC-12, AC-19: PRODUCT_CHANGED and state 409 reload product while LAST_ACTIVE_VARIANT does not
  it('reloads the product on PRODUCT_CHANGED and state 409 conflicts during variant actions', async () => {
    const user = userEvent.setup();
    let getCount = 0;
    let current = makeProduct();
    const reloaded = makeProduct({
      version: 2,
      availableStock: 1,
      variants: [
        { ...current.variants[0], archivedAt: '2026-10-25T10:00:00.000Z' },
        current.variants[1],
      ],
    });
    const fetchMock = installFetch((url, init) => {
      if (url === '/api/products/product-1/variants/variant-s/archive' && init?.method === 'POST') {
        current = reloaded;
        return jsonResponse(409, {
          error: 'PRODUCT_CHANGED',
          message: 'This product changed somewhere else.',
        });
      }
      if (url === '/api/products/product-1/variants/variant-s/restore' && init?.method === 'POST') {
        current = makeProduct({ version: 3 });
        return jsonResponse(409, {
          error: 'VARIANT_NOT_ARCHIVED',
          message: 'This variant is already active.',
        });
      }
      if (url === '/api/products/product-1' && (!init?.method || init.method === 'GET')) {
        getCount += 1;
        return jsonResponse(200, { success: true, data: current });
      }
      return standardMetadata()(url);
    });

    renderPage();
    await screen.findByRole('heading', { name: 'Oxford shirt' });
    expect(getCount).toBe(1);

    // PRODUCT_CHANGED shows alert and triggers GET reload
    await user.click(screen.getAllByRole('button', { name: 'Archive S' })[0]);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/This product changed somewhere else\./);
    expect(await screen.findByText('1 variant · 1 archived')).toBeVisible();
    expect(getCount).toBe(2);

    // State 409 (VARIANT_NOT_ARCHIVED) also shows message and triggers GET reload
    await user.click(screen.getAllByRole('button', { name: 'Restore S' })[0]);
    expect(await screen.findByText(/This variant is already active\./)).toBeVisible();
    expect(await screen.findByText('2 variants')).toBeVisible();
    expect(getCount).toBe(3);
    expect(fetchMock).toHaveBeenCalled();
  });

  // covers spec 0011 AC-12: archived product hides variant archive/restore/image buttons; live product keeps image controls on archived matrix rows
  it('hides variant controls when the product is archived and keeps image upload and remove working on an archived matrix row', async () => {
    const user = userEvent.setup();
    const archivedProd = makeProduct({
      isArchived: true,
      archivedAt: '2026-10-25T10:00:00.000Z',
      variants: [
        { ...makeProduct().variants[0], archivedAt: '2026-10-25T09:00:00.000Z' },
        makeProduct().variants[1],
      ],
    });
    installFetch((url) => {
      if (url === '/api/products/product-1') {
        return jsonResponse(200, { success: true, data: archivedProd });
      }
      return standardMetadata()(url);
    });

    const { unmount } = renderPage();
    await screen.findByRole('heading', { name: 'Oxford shirt' });
    expect(screen.queryByRole('button', { name: 'Archive M' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Restore S' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Upload image for S')).not.toBeInTheDocument();
    unmount();

    // Now render live product with archived matrix row S that has an image -> Remove image control works via PATCH
    let liveProd = makeProduct({
      variants: [
        {
          ...makeProduct().variants[0],
          archivedAt: '2026-10-25T09:00:00.000Z',
          imageUrl: 'https://res.cloudinary.com/demo/s.png',
        },
        makeProduct().variants[1],
      ],
    });
    let removedImage = false;
    installFetch((url, init) => {
      if (url === '/api/products/product-1' && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as { variants: { imageUrl?: string | null }[] };
        expect(body.variants[0].imageUrl).toBeNull();
        removedImage = true;
        liveProd = {
          ...liveProd,
          version: 2,
          variants: [{ ...liveProd.variants[0], imageUrl: null }, liveProd.variants[1]],
        };
        return jsonResponse(200, { success: true, data: liveProd });
      }
      if (url === '/api/products/product-1') {
        return jsonResponse(200, { success: true, data: liveProd });
      }
      return standardMetadata()(url);
    });

    renderPage();
    await screen.findByRole('heading', { name: 'Oxford shirt' });
    expect(screen.getAllByLabelText('Upload image for S').length).toBeGreaterThan(0);
    await user.click(screen.getAllByRole('button', { name: 'Remove image for S' })[0]);
    expect(await screen.findByText('Variant image removed')).toBeVisible();
    expect(removedImage).toBe(true);
  });

  // covers spec 0011 AC-13, AC-19: Set aside renders America/New_York timezone date, toggles via keyboard, and displays gained-option hint
  it('formats set-aside dates in America/New_York, toggles via keyboard, and shows gained-option hints', async () => {
    const user = userEvent.setup();
    const withGainedOption = makeProduct({
      options: [
        { name: 'Size', values: ['S', 'M'] },
        { name: 'Fabric', values: ['Cotton'] },
      ],
      variants: [
        { ...makeProduct().variants[0], combination: { Size: 'S', Fabric: 'Cotton' } },
        { ...makeProduct().variants[1], combination: { Size: 'M', Fabric: 'Cotton' } },
      ],
      setAsideVariants: [
        {
          id: 'variant-xl',
          combination: { Size: 'XL' },
          sku: 'SHIRT-XL',
          price: 1600,
          cost: 800,
          stockCount: 4,
          imageUrl: null,
          stockStatus: 'lowStock',
          archivedAt: '2026-10-25T20:00:00.000Z',
          hasOrders: true,
        },
      ],
    });
    installFetch((url) => {
      if (url === '/api/products/product-1') {
        return jsonResponse(200, { success: true, data: withGainedOption });
      }
      if (url === '/api/business/me') {
        return jsonResponse(200, {
          success: true,
          data: { currency: 'BDT', timezone: 'America/New_York' },
        });
      }
      if (url === '/api/categories') {
        return jsonResponse(200, { success: true, data: [category] });
      }
      return undefined;
    });

    renderPage();
    await screen.findByRole('heading', { name: 'Oxford shirt' });
    const toggle = screen.getByRole('button', { name: /Set aside variants \(1\)/i });
    toggle.focus();
    await user.keyboard('{Enter}');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    // 2026-10-25T20:00:00Z is Oct 25, 2026 in America/New_York
    expect(screen.getByText(/Oct 25, 2026/)).toBeVisible();

    const restoreBtn = screen.getByRole('button', { name: 'Restore XL' });
    expect(restoreBtn).toBeDisabled();
    const hintId = restoreBtn.getAttribute('aria-describedby');
    expect(document.getElementById(hintId!)).toHaveTextContent(
      "This variant was set aside before Fabric was added, so it can't come back",
    );
  });

  // covers spec 0011 AC-7, AC-14: edit sheet allows editing archived matrix rows and surfaces archived-variant DUPLICATE_SKU copy
  it('keeps archived matrix rows editable in the edit sheet and shows archived-variant duplicate SKU wording on save', async () => {
    const user = userEvent.setup();
    const prod = makeProduct({
      variants: [
        { ...makeProduct().variants[0], archivedAt: '2026-10-25T10:00:00.000Z', stockCount: 3 },
        makeProduct().variants[1],
      ],
    });
    let patchAttempt = 0;
    installFetch((url, init) => {
      if (url === '/api/products/product-1' && init?.method === 'PATCH') {
        patchAttempt += 1;
        if (patchAttempt === 1) {
          return jsonResponse(409, {
            error: 'DUPLICATE_SKU',
            message: 'SKU is held by an archived variant.',
            existingProductId: 'product-1',
            existingVariantId: 'variant-set-aside',
            archived: true,
          });
        }
        const body = JSON.parse(String(init.body)) as { variants: { stockCount: number }[] };
        expect(body.variants[0].stockCount).toBe(9);
        return jsonResponse(200, {
          success: true,
          data: {
            ...prod,
            version: 2,
            variants: [{ ...prod.variants[0], stockCount: 9 }, prod.variants[1]],
          },
        });
      }
      if (url === '/api/products/product-1') {
        return jsonResponse(200, { success: true, data: prod });
      }
      return standardMetadata()(url);
    });

    renderPage();
    await screen.findByRole('heading', { name: 'Oxford shirt' });
    await user.click(screen.getByRole('button', { name: 'Edit product' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit product' });

    // Archived matrix row S has Archived badge and enabled stock input
    expect(within(dialog).getByText('Archived')).toBeVisible();
    const stockInputs = within(dialog).getAllByLabelText('Stock count');
    // Index 0 is product-level Stock count (disabled); index 1 is variant S (archived matrix row -> enabled!)
    expect(stockInputs[1]).not.toBeDisabled();
    await user.clear(stockInputs[1]);
    await user.type(stockInputs[1], '9');

    // First save hits 409 DUPLICATE_SKU for archived variant
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect(
      await within(dialog).findByText('That SKU belongs to an archived variant'),
    ).toBeVisible();

    // Second save succeeds with updated archived matrix stockCount = 9
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Product updated')).toBeVisible();
  });

  // covers spec 0011 AC-7: same-product payload clash on edit shows inline guidance instead of a self-link
  it('shows inline SKU guidance without a self-link when edit returns a same-product payload DUPLICATE_SKU', async () => {
    const user = userEvent.setup();
    const prod = makeProduct();
    installFetch((url, init) => {
      if (url === '/api/products/product-1' && init?.method === 'PATCH') {
        return jsonResponse(409, {
          error: 'DUPLICATE_SKU',
          message: 'SKU "OX-S" is used more than once. Each variant needs a unique SKU',
          existingProductId: 'product-1',
          existingVariantId: null,
          archived: false,
          field: 'variants',
        });
      }
      if (url === '/api/products/product-1') {
        return jsonResponse(200, { success: true, data: prod });
      }
      return standardMetadata()(url);
    });

    renderPage();
    await screen.findByRole('heading', { name: 'Oxford shirt' });
    await user.click(screen.getByRole('button', { name: 'Edit product' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit product' });

    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));

    expect(
      await within(dialog).findByText('Give every variant, and the product, its own SKU.'),
    ).toBeVisible();
    expect(
      within(dialog).queryByRole('link', { name: 'Open the existing product' }),
    ).not.toBeInTheDocument();
  });
});

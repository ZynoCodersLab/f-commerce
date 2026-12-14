import { describe, it, expect, vi, beforeEach, type Mocked } from 'vitest';
import { BusinessService, AddressData } from '../../application/services/business.service.js';
import { Business, Currency } from '../../domain/entities/business.entity.js';
import { IBusinessRepository } from '../../domain/repositories/business.repository.js';
import type { BusinessLogoStorage } from '../../application/ports/business-logo-storage.js';

const mockBusinessRepository = {
  findById: vi.fn(),
  updateProfile: vi.fn(),
  completeOnboarding: vi.fn(),
  saveDraft: vi.fn(),
} as unknown as Mocked<IBusinessRepository>;

const mockLogoStorage = {
  uploadBusinessLogo: vi.fn(),
} as unknown as Mocked<BusinessLogoStorage>;

const ACTOR_USER_ID = 'user-1';
const MOCK_DATE = new Date('2026-01-01');

const VALID_ADDRESS: AddressData = {
  street: '123 Main St',
  city: 'Dhaka',
  region: 'Dhaka Division',
  postalCode: '1000',
  country: 'Bangladesh',
};

function makeBusiness(overrides: Partial<Business> = {}): Business {
  return {
    id: 'biz1',
    name: 'Test Co',
    currency: 'BDT',
    timezone: 'Asia/Dhaka',
    logoUrl: undefined,
    address: undefined,
    onboardingComplete: false,
    createdAt: MOCK_DATE,
    updatedAt: MOCK_DATE,
    ...overrides,
  } as Business;
}

describe('Business Service Integration Tests', () => {
  let businessService: BusinessService;

  beforeEach(() => {
    vi.clearAllMocks();
    businessService = new BusinessService(mockBusinessRepository, mockLogoStorage);
  });

  describe('Logo upload and persistence workflow', () => {
    // This test verifies the fix for: Logo upload URL is never persisted
    // Covers: After uploading a logo, the URL should be persisted to the business
    it('uploads logo and persists the returned URL to the business', async () => {
      const logoUrl = 'https://media.example.com/business-logos/biz1/test.png';

      // Mock storage upload response
      mockLogoStorage.uploadBusinessLogo.mockResolvedValueOnce({
        url: logoUrl,
        key: 'business-logos/biz1/test.png',
      });

      // Mock updateBusiness to return the updated business with the logo URL
      mockBusinessRepository.updateProfile.mockResolvedValueOnce(makeBusiness({ logoUrl }));

      // Step 1: Upload logo
      const uploadResult = await businessService.uploadLogo('biz1', Buffer.from('fake-image'));
      expect(uploadResult.logoUrl).toBe(logoUrl);

      // Step 2: Persist the logo URL (controller would call this)
      const updatedBusiness = await businessService.updateBusiness(
        'biz1',
        { logoUrl },
        ACTOR_USER_ID,
      );

      // Verify the business now has the logo URL
      expect(updatedBusiness?.logoUrl).toBe(logoUrl);
      expect(mockBusinessRepository.updateProfile).toHaveBeenCalledWith(
        'biz1',
        { logoUrl },
        { userId: ACTOR_USER_ID },
      );
    });

    it('preserves previously uploaded logo during onboarding completion', async () => {
      const logoUrl =
        'https://res.cloudinary.com/demo/image/upload/v123/business-logos/prior-upload.png';

      // First, simulate a prior logo upload that was persisted
      mockBusinessRepository.updateProfile.mockResolvedValueOnce(makeBusiness({ logoUrl }));

      // Then, complete onboarding (which includes logoUrl in the update)
      mockBusinessRepository.completeOnboarding.mockResolvedValueOnce(
        makeBusiness({
          name: 'My Business',
          onboardingComplete: true,
          logoUrl, // Should preserve this
        }),
      );

      // Persist logo after upload
      await businessService.updateBusiness('biz1', { logoUrl }, ACTOR_USER_ID);

      // Complete onboarding with logo
      const result = await businessService.completeOnboarding(
        'biz1',
        {
          name: 'My Business',
          currency: 'USD' as Currency,
          timezone: 'Asia/Dhaka',
          address: VALID_ADDRESS,
          logoUrl, // Include the already-uploaded logo
        },
        ACTOR_USER_ID,
      );

      expect(result?.onboardingComplete).toBe(true);
      expect(result?.logoUrl).toBe(logoUrl);
    });
  });

  describe('updateBusiness', () => {
    it('updates business with logo URL', async () => {
      const logoUrl = 'https://res.cloudinary.com/demo/test.png';
      const updatedBusiness = makeBusiness({ logoUrl });
      mockBusinessRepository.updateProfile.mockResolvedValueOnce(updatedBusiness);

      const result = await businessService.updateBusiness('biz1', { logoUrl }, ACTOR_USER_ID);

      expect(mockBusinessRepository.updateProfile).toHaveBeenCalledWith(
        'biz1',
        { logoUrl },
        { userId: ACTOR_USER_ID },
      );
      expect(result?.logoUrl).toBe(logoUrl);
    });
  });

  describe('uploadLogo', () => {
    it('uploads image buffer to object storage and returns public URL', async () => {
      const logoUrl = 'https://media.example.com/business-logos/biz1/abc.png';
      mockLogoStorage.uploadBusinessLogo.mockResolvedValueOnce({
        url: logoUrl,
        key: 'business-logos/biz1/abc.png',
      });

      const result = await businessService.uploadLogo('biz1', Buffer.from('image'));

      expect(mockLogoStorage.uploadBusinessLogo).toHaveBeenCalledWith(Buffer.from('image'), 'biz1');
      expect(result.logoUrl).toBe(logoUrl);
    });

    it('propagates storage upload errors', async () => {
      mockLogoStorage.uploadBusinessLogo.mockRejectedValueOnce(new Error('Upload failed'));

      await expect(businessService.uploadLogo('biz1', Buffer.from('image'))).rejects.toThrow(
        'Upload failed',
      );
    });
  });
});

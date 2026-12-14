/** The storage boundary the business profile use cases depend on. */
export interface UploadedBusinessLogo {
  url: string;
  key: string;
}

export interface BusinessLogoStorage {
  /** Upload one validated business logo and return its public URL and object key. */
  uploadBusinessLogo(buffer: Buffer, businessId: string): Promise<UploadedBusinessLogo>;
}

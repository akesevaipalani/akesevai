import test from 'node:test';
import assert from 'node:assert/strict';
import { TAMIL_NADU_38_DISTRICTS } from './districtSourcesInventory.js';
import { validateExplicitSourceUrl } from './officialDomainPolicy.js';

test('all 38 collectorate source keys accept only their registered district host and approved S3WaaS CDN', () => {
  for (const district of TAMIL_NADU_38_DISTRICTS) {
    const sourceKey = 'dist_' + district.id + '_collectorate';
    const official = validateExplicitSourceUrl(district.recruitmentUrl, sourceKey, 'notice');
    assert.equal(official.valid, true, district.id + ' official recruitment URL must pass');
    const wrongHost = validateExplicitSourceUrl('https://untrusted.example/recruitment', sourceKey, 'notice');
    assert.equal(wrongHost.valid, false, district.id + ' must reject an unrelated host');
    const cdnbbsr = validateExplicitSourceUrl('https://cdnbbsr.s3waas.gov.in/s3waas-assets/example.pdf', sourceKey, 'notice');
    assert.equal(cdnbbsr.valid, true, district.id + ' approved cdnbbsr S3WaaS CDN must pass');
    const cdn = validateExplicitSourceUrl('https://cdn.s3waas.gov.in/s3waas-assets/example.pdf', sourceKey, 'notice');
    assert.equal(cdn.valid, true, district.id + ' live district notice CDN hostname must pass');
  }
});

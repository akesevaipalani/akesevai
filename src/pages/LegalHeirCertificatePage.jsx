import React from 'react';
import ServiceGuidancePageTemplate from '../components/ServiceGuidancePageTemplate';
import { SEO03_SERVICE_PAGES } from '../data/seo03ServicePagesData';

export const pageMeta = {
  id: 'legal-heir-certificate',
  title: SEO03_SERVICE_PAGES['legal-heir-certificate'].seo.title
};

export default function LegalHeirCertificatePage({ navigate, lang = 'ta' }) {
  return (
    <ServiceGuidancePageTemplate
      service={SEO03_SERVICE_PAGES['legal-heir-certificate']}
      navigate={navigate}
      lang={lang}
    />
  );
}

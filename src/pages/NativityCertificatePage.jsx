import React from 'react';
import ServiceGuidancePageTemplate from '../components/ServiceGuidancePageTemplate';
import { SEO03_SERVICE_PAGES } from '../data/seo03ServicePagesData';

export const pageMeta = {
  id: 'nativity-certificate',
  title: SEO03_SERVICE_PAGES['nativity-certificate'].seo.title
};

export default function NativityCertificatePage({ navigate, lang = 'ta' }) {
  return (
    <ServiceGuidancePageTemplate
      service={SEO03_SERVICE_PAGES['nativity-certificate']}
      navigate={navigate}
      lang={lang}
    />
  );
}

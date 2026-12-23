import React from 'react';
import ServiceGuidancePageTemplate from '../components/ServiceGuidancePageTemplate';
import { SEO03_SERVICE_PAGES } from '../data/seo03ServicePagesData';

export const pageMeta = {
  id: 'first-graduate-certificate',
  title: SEO03_SERVICE_PAGES['first-graduate-certificate'].seo.title
};

export default function FirstGraduateCertificatePage({ navigate, lang = 'ta' }) {
  return (
    <ServiceGuidancePageTemplate
      service={SEO03_SERVICE_PAGES['first-graduate-certificate']}
      navigate={navigate}
      lang={lang}
    />
  );
}

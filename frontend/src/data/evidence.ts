import { SOURCES } from '../domain/regulations/sources';
export const evidence = {
  profile: {
    title: 'Assumed Bangkok Y.5-10 rule profile',
    url: 'https://webportal.bangkok.go.th/public/user_files_editor/76/law/tk10.pdf',
    status: 'No authoritative zoning or overlay geometry is included. Actual zoning and containment are UNKNOWN. Statutory citations support conditional calculations, not geographic identification.',
  },
  roads: {
    title: 'OpenStreetMap road geometry',
    url: 'https://api.openstreetmap.org/api/0.6/map?bbox=100.5500,13.8410,100.5580,13.8480',
    retrieved: '2026-12-04',
    attribution: '© OpenStreetMap contributors',
    licence: 'ODbL 1.0; road geometry and names only. No ownership, certified width or access rights established.',
    licenceUrl: 'https://www.openstreetmap.org/copyright',
  },
};

// Source provenance is shared with the executable rules; currency qualifications remain visible.
export const legalSources = [
  { title: '2015 continuation provision', clause: 'Town Planning Act amendment, section 14', url: 'https://webportal.bangkok.go.th/upload/user/00000121/File2020/Up%20Law/cityplan-1.pdf', status: 'Continuation evidence; not an executable rule.' },
  { title: '2019 Town Planning Act', clause: 'Section 111', url: 'https://gov.bangkok.go.th/LegalDetail?id=da385b9a-0a61-4c8e-9efc-9fa303717b20', status: 'Continuation evidence; not an executable rule.' },
  { title: '2026 BMA planning ordinance', clause: 'Clause 2 commencement; clause 6 factories; clause 19 adds medical/public-health exemption 37/1', url: 'https://drive.google.com/file/d/19UNkxPRKMyYwGJVqXhQ8SvF_SBYuz1vo/view', status: 'All six pages of Council-linked Gazette PDF visually checked. Published 2026-03-13; effective 2026-03-14. Factory provisions and specified public/charitable medical exemption, not fourth revision. Residential/ratio clauses used here unchanged.' },
  ...Object.values(SOURCES).map(source=>({title:source.title,clause:source.clause,url:source.url,status:`${source.textConfidence} text. ${source.commencement} ${source.amendmentReview}`})),
];

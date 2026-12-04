# ParcelLab — synthetic-only release candidate

This browser demonstration uses an **assumed Bangkok Y.5-10 rule profile**. It does **not** identify actual geographic zoning or verify containment. Both are always UNKNOWN. The fictional parcel, road frontage, width and legal access are assumptions; no property or development is legally approved or certified.

Retained: polygon drawing/editing, canonical EPSG:32647 measurements, hypothetical frontage/road controls, three bounded building types, conditional calculations, stepped/conservative 3D envelopes, two alternative designs, measured floor schedules and four-state compliance checklists. OSM roads/buildings are real mapped context with disclosed estimated heights and incomplete coverage, not legal access evidence. Offline local calculations and SVG fallback remain available.

Missing compared with the preserved private/local application: authoritative zoning outline, real geographic classification and full-polygon containment/distance, geographic rejection at zone boundaries, zone-view control and mapped-overlay intersection evidence. Valid geometry can be outside the assumed profile's geography and still be edited; applicability stays UNKNOWN. This reduced scope does not fully meet authoritative zoning-identification requirements.

## Local setup

Requires a compatible Node/npm toolchain. A clean checkout can use `npm ci` with the included lockfile, then `npm run build` and `npm run preview`. No environment variables, assessment credentials or account login are required. Development uses 127.0.0.1:5174; production preview uses 127.0.0.1:4174. Tests: `npm test`, `npm run check`, and `npm run test:e2e` with the preview running. Build output is `dist`; no deployment is performed by these commands. Network access is optional for raster tiles and source links.

## Licensing and release status

Original ParcelLab application source is MIT licensed. Copyright (c) 2026 Pasupuleti Charan Kumar. See [LICENSE](LICENSE) and [licence scope](licensing/SOURCE-LICENCE-SCOPE.md). Third-party dependencies, OpenStreetMap extracts and tiles retain their own licences and attribution; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). The production build includes licence texts, notices, data attribution and OSM extracts.

Proposed repository: PasupuletiC/parcellab. Preferred host: Vercel; configuration uses Node 24.x, Vite, npm ci --ignore-scripts and npm run build, output dist. This records a proposal, not a claim that a public repository or deployment exists.

The exact original assessment wording/source-publication terms were not recovered and are not verified. The candidate acknowledges this uncertainty and accepts the synthetic-only proposal with incomplete geographic zoning and containment coverage. This is the candidate's decision, not an assessor waiver.

The candidate explicitly authorises publication to PasupuletiC/parcellab and deployment on a confirmed personal Vercel account using an eligible free plan. Submission and external permission messages remain unauthorised. The release policy permits explicitly accepted unavailable assessment terms while keeping verification false; known rights restrictions remain blocking. Account scope, non-overwrite checks and exact public-file manifests must pass before any external action. Do not publish the original workspace, BMA geometry, Git history, screenshots, environments or transcripts. Use only the separately reviewed final allowlist and approved production hashes.

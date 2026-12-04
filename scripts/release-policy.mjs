export function evaluateReleasePolicy(a, licenceExists) {
  const keys=['ownershipConfirmed','mitGrantApproved','reducedZoningScopeAcceptedForPublicRelease','geographicLimitationsAcceptedByCandidate','publicationAuthorised','deploymentAuthorised'];
  const blocked=keys.filter(k=>a[k]!==true);
  const verified=a.assessmentTermsReviewedAndCompatible===true;
  const accepted=a.assessmentTermsUnavailableAcknowledged===true && a.publicationWithUnverifiedAssessmentTermsExplicitlyApproved===true;
  if(!verified&&!accepted) blocked.push('assessment terms neither verified compatible nor explicitly accepted as unverified');
  if(a.knownRightsRestrictionIdentified===true) blocked.push('known rights restriction');
  if(typeof a.copyrightHolder!=='string'||!a.copyrightHolder.trim()) blocked.push('copyright holder not confirmed');
  if(!Number.isInteger(a.copyrightYear)) blocked.push('copyright year not confirmed');
  if(!licenceExists) blocked.push('approved original-source LICENSE not activated');
  return {ready:blocked.length===0,blocked,assessmentTermsVerified:verified,assessmentTermsBasis:verified?'verified-compatible':accepted?'explicitly-accepted-unverified':'unresolved',note:'Local approval gate only. Known restrictions, account scope, exact file hashes and publication safety must still be checked. No deployment or submission is performed.'};
}

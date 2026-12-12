// Edit these to brand the app for your company.
export const CONFIG = {
  appName: 'RigCheck',
  companyName: 'Veristic Manufacturing', // shown on the report, certificate and portal
  companyTagline: 'Rig Design & Engineering',
  companyContact: '[Address] · [Phone] · [Website]',
  inspectionIntervalMonths: 24,         // Cat III repeat interval used for "next due"
  standard: 'API RP 4G',
  // Rig series, worked out from the mast serial number (first match wins). Edit to suit.
  seriesRules: [
    [/DMAX/i, 'DMAX'],
    [/^VRR-?B/i, 'B-series'],
    [/^VRR-?C/i, 'C-series'],
    [/^(VRR-?D|D\d)/i, 'D-series'],
    [/^CAC-?H/i, 'H-series'],
    [/^UDC/i, 'UDC'],
    [/^CAC\d/i, 'CAC'],
  ],
};

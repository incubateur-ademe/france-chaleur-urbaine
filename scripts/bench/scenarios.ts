export type Scenario = {
  /** Sent with the session cookie of the environment, skipped when it has none */
  auth?: boolean;
  /** JSON body: the request becomes a POST */
  body?: unknown;
  name: string;
  path: string;
  /** Overrides the number of runs (rate-limited routes) */
  runs?: number;
};

const trpc = (procedure: string, input?: unknown) =>
  `/api/trpc/${procedure}${input === undefined ? '' : `?input=${encodeURIComponent(JSON.stringify(input))}`}`;

// One point per eligibility case: what makes a test cheap or expensive is the size of the geometries around it.
export const eligibilityPoints = [
  { lat: 48.8566, lon: 2.3522, name: 'paris-hotel-de-ville' }, // 93 653-point network at 72 m, outside any PDP
  { lat: 48.81857, lon: 2.33866, name: 'paris-pdp' }, // inside the 134 956-point PDP, network at 12 m
  { lat: 49.1193, lon: 6.1757, name: 'metz-pdp' }, // inside a PDP, heaviest network geometry (1.5 MB) at 5 m
  { lat: 45.764, lon: 4.8357, name: 'lyon-reseau-loin' }, // 66 694-point network at 444 m
  { lat: 45.46255, lon: 6.96306, name: 'val-d-isere-petit-reseau' }, // isolated 28-point network at 26 m
  { lat: 43.2872, lon: 3.51642, name: 'agde-petit-reseau-loin' }, // isolated small network at 397 m
  { lat: 46.5, lon: 2.0, name: 'creuse-rien' }, // nothing within 16 km
  { lat: 46.31666, lon: 0.2161, name: 'couhe-sans-trace' }, // network without trace in the commune
  { lat: 47.28354, lon: -2.22451, name: 'saint-nazaire-zone-future' }, // construction zone and PDP of a future network
  { lat: 49.43683, lon: 2.09101, name: 'beauvais-trace-futur' }, // network under construction at 40 m, outside any PDP
];

const lyon = { lat: 45.764, lon: 4.8357 };

/** 1.5 km² in the centre of Lyon */
export const lyonArea = [
  [4.83, 45.755],
  [4.85, 45.755],
  [4.85, 45.77],
  [4.83, 45.77],
  [4.83, 45.755],
];

/** 1.9 km across the same area */
export const lyonLine = [
  [
    [4.83, 45.76],
    [4.84, 45.765],
    [4.85, 45.77],
  ],
];

export const scenarios: Scenario[] = [
  // No database access: the share of the network, the proxy and the web container in every other timing.
  { name: 'temoin/health', path: '/api/health' },

  ...eligibilityPoints.map(({ lat, lon, name }) => ({ name: `eligibilite/${name}`, path: `/api/v1/eligibility?lat=${lat}&lon=${lon}` })),

  // Same lookup by primary key, tables from 30 MB to 5.3 GB and tiles from 1 kB to 957 kB.
  { name: 'tuiles/reseaux-paris-z12', path: '/api/map/reseaux-de-chaleur/12/2074/1409' },
  { name: 'tuiles/reseaux-lyon-z8', path: '/api/map/reseaux-de-chaleur/8/131/91' },
  { name: 'tuiles/bdnb-paris-z12-957ko', path: '/api/map/bdnb-batiments/12/2076/1408' },
  { name: 'tuiles/bdnb-lyon-z14', path: '/api/map/bdnb-batiments/14/8412/5844' },
  { name: 'tuiles/bdnb-creuse-z14-1ko', path: '/api/map/bdnb-batiments/14/8283/5795' },
  { name: 'tuiles/besoins-lyon-z12', path: '/api/map/besoins-en-chaleur/12/2103/1461' },
  { name: 'tuiles/enrr-paris-z8', path: '/api/map/enrr-mobilisables/8/129/88' },

  // Point lookups in the 18 GB building tables.
  { name: 'batiments/bdnb-lyon', path: trpc('bdnb.getBdnbBatimentDetails', { batiment_groupe_id: 'bdnb-bg-J9U5-X9M8-Y4TF' }) },
  { name: 'batiments/bdnb-creuse', path: trpc('bdnb.getBdnbBatimentDetails', { batiment_groupe_id: 'bdnb-bg-9N1V-TJWL-VLGK' }) },
  { name: 'batiments/batenr-lyon', path: trpc('batEnr.getBatEnrBatimentDetails', lyon) },
  { name: 'batiments/batenr-val-d-isere', path: trpc('batEnr.getBatEnrBatimentDetails', { lat: 45.46255, lon: 6.96306 }) },

  { name: 'carte/extraction-zone-lyon', path: trpc('data.getPolygonSummary', { coordinates: lyonArea }) },
  { name: 'carte/densite-thermique-lyon', path: trpc('data.getDensiteThermiqueLineaire', { coordinates: lyonLine }) },

  { body: { city: 'Lyon', cityCode: '69382', ...lyon }, name: 'comparateur/location-infos-lyon', path: '/api/location-infos' },
  {
    body: { city: "Val-d'Isère", cityCode: '73304', lat: 45.46255, lon: 6.96306 },
    name: 'comparateur/location-infos-val-d-isere',
    path: '/api/location-infos',
  },

  { name: 'reseaux/liste', path: trpc('reseaux.listNetworks') },
  { name: 'reseaux/api-v1-networks', path: '/api/v1/networks', runs: 2 }, // limited to 2 calls per minute

  { auth: true, name: 'demandes/liste-admin', path: trpc('demands.admin.list') },
];

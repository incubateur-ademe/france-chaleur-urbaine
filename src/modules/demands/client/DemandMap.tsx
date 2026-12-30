import { AdressesEligiblesLayer } from '@/modules/map/client/layers/AdressesEligiblesLayer';
import { Map } from '@/modules/map/client/Map';

import type { Row } from './demand-list';
export function DemandMap({ demand: d, admin = false }: { demand: Row; admin?: boolean }) {
  return (
    d.Latitude != null &&
    d.Longitude != null && (
      <div className={admin ? 'relative h-80 lg:h-[580px]' : 'relative h-72 my-4'}>
        <Map
          initialView={{ center: [d.Longitude, d.Latitude], zoom: 15 }}
          config={{
            reseauxDeChaleur: { show: true },
            reseauxEnConstruction: true,
            zonesDeDeveloppementPrioritaire: true,
          }}
        >
          <AdressesEligiblesLayer
            adresses={[{ address: d.Adresse, id: d.id, latitude: d.Latitude, longitude: d.Longitude, typeDeLogement: d.Structure }]}
            selectedId={d.id}
          />
        </Map>
      </div>
    )
  );
}

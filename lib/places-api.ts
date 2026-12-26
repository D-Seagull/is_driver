import { api } from './api';

export interface NewPlace {
  /** Coordinates, or a Google Maps link as the phone shares it. */
  position: string;
  name: string;
  kind: 'PARKING' | 'INDUSTRIAL';
  /** null = the driver doesn't know. */
  fee: boolean | null;
  guarded: boolean;
}

/** Adds a parking to the company's list; `created: false` = it was already there. */
export async function savePlace(
  place: NewPlace,
): Promise<{ created: boolean; parking: { id: string; name: string } }> {
  const { data } = await api.post('/road-places/saved', place);
  return data;
}

#!/usr/bin/env bash
# Download OSM vectors for the core area (bbox S,W,N,E) into data-raw/osm.json.
# overpass-api.de may be unreachable; the maps.mail.ru mirror was used for v2.
set -euo pipefail
BBOX="-7.905,112.625,-7.805,112.690"
URL="${OVERPASS_URL:-https://maps.mail.ru/osm/tools/overpass/api/interpreter}"
mkdir -p data-raw
Q="[out:json][timeout:180];(
 way[building]($BBOX); way[highway]($BBOX); way[railway]($BBOX); way[waterway]($BBOX);
 way[landuse]($BBOX); relation[landuse]($BBOX); way[natural]($BBOX);
 node[place]($BBOX); nwr[historic]($BBOX); nwr[tourism]($BBOX); nwr[amenity]($BBOX);
);out body geom;"
curl -sS --data-urlencode "data=$Q" "$URL" -o data-raw/osm.json
echo "saved data-raw/osm.json"

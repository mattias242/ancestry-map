#!/bin/sh
# Download the open map data into sources/. Usage: ./fetch-sources.sh [west south east north]
# The four numbers are the area to draw with a detailed coastline: 'basemap.detail' in the config.
set -eu
mkdir -p sources && cd sources
for name in land lakes lakes_europe admin_0_boundary_lines_land; do
  curl -fsSLO "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_$name.geojson"
done
for country in ${COUNTRIES:-SE}; do
  curl -fsSLO "https://download.geonames.org/export/dump/$country.zip"
  unzip -qo "$country.zip" "$country.txt" && rm "$country.zip"
done
if [ $# -eq 4 ]; then
  rm -f coast.json
  for server in overpass-api.de overpass.private.coffee; do
    curl -fsSL -o coast.json "https://$server/api/interpreter" \
      --data-urlencode "data=[out:json][timeout:60];way[natural=coastline]($2,$1,$4,$3);out geom;" && break
  done
  [ -s coast.json ] || { echo "No coastline: both Overpass servers failed, try again later." >&2; exit 1; }
fi
ls -lh

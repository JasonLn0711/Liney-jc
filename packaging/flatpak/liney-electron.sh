#!/bin/sh
set -eu
# The Electron BaseApp provides Zypak child-process isolation inside Flatpak.
exec zypak-wrapper "/app/opt/LineyJC/liney-jc" "$@"

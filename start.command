#!/bin/bash
# Double-click to start the to-do list and open it in your browser.
cd "$(dirname "$0")"
(sleep 1; open "http://localhost:4173") &
node server.js

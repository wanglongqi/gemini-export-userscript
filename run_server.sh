#!/bin/bash

# Simple script to start the Gemini Export server

# Check if Python is installed
if ! command -v python3 &> /dev/null
then
    echo "Python 3 could not be found. Please install it to continue."
    exit
fi

echo "Starting Gemini Export Server..."
python3 server/app.py

#!/bin/bash

if [ "$#" -ne 7 ]; then
    echo "Usage: $0 framekm_folder metadata_folder log_file_path events_file_path framekm_short_folder framekm_custom_folder landmarks_metadata_folder"
    exit 1
fi

folder1="$1"
folder2="$2"
log_file_path="$3"
events_file_path="$4"
framekm_short_folder="$5"
framekm_custom_folder="$6"
landmarks_metadata_folder="$7"
max_lines=100000 # approximately 2MB of logs
min_file_size=$((100 * 1024)) # 100KB
max_file_size=$((7 * 1024 * 1024))  # 7 MB
min_file_size_short=$((10 * 1024)) # 20KB

# Remove all empty and size zero files from folder2
find "$folder2" -type f -empty -exec rm -f {} +
find "$folder2" -type f -size 0 -exec rm -f {} +

# Remove framekm files less than 100 KB and corresponding metadata files
find "$folder1" -type f -size -${min_file_size}c | while read -r file; do
    base_name=$(basename "$file")
    json_file="${folder2}/${base_name}.json"
    
    echo "1.Removing: $file and $json_file"
    rm -f "$file" "$json_file"
done

# Process files in folder1
find "$folder1" -type f | while read -r file; do
    base_name=$(basename "$file")
    json_file="${folder2}/${base_name}.json"
    

    #check how does thos behave with 0bytes files
    #startwriting to 0bytes file and turn off dashcam
    if [[ ! -s "$json_file" ]]; then
        echo "2.Removing: $file"
        rm -f "$file"
    fi
done

# Repeat steps for files in short framekm folder
find "$framekm_short_folder" -type f -size -${min_file_size_short}c | while read -r file; do
    base_name=$(basename "$file")
    json_file="${folder2}/${base_name}.json"
    
    echo "3.Removing: $file and $json_file"
    rm -f "$file" "$json_file"
done

find "$framekm_short_folder" -type f | while read -r file; do
    base_name=$(basename "$file")
    json_file="${folder2}/${base_name}.json"
    
    if [[ ! -s "$json_file" ]]; then
        echo "4.Removing: $file"
        rm -f "$file"
    fi
done

# Repeat steps for files in custom framekm folder
find "$framekm_custom_folder" -type f | while read -r file; do
    base_name=$(basename "$file")
    json_file="${folder2}/${base_name}.json"
    
    if [[ ! -s "$json_file" ]]; then
        echo "5.Removing: $file"
        rm -f "$file"
    fi
done

# Repeat steps for files in landmarks metadata folder
find "$landmarks_metadata_folder" -type f | while read -r file; do
    base_name=$(basename "$file")
    json_file="${folder2}/${base_name}"
    
    if [[ ! -s "$json_file" ]]; then
        echo "6.Removing: $file"
        rm -f "$file"
    fi
done

# Check and truncate the log file if it's larger than 7 MB / 100000 lines
if [ -e "$log_file_path" ]; then
    file_size=$(wc -c < "$log_file_path")
    if [ "$file_size" -gt "$max_file_size" ]; then
        tail -n "$max_lines" "$log_file_path" > "${log_file_path}.tmp" && mv "${log_file_path}.tmp" "$log_file_path"
        echo "1.Truncated $log_file_path to the last $max_lines lines"
    fi
fi

# Check and truncate the events file
if [ -e "$events_file_path" ]; then
    file_size=$(wc -c < "$events_file_path")
    if [ "$file_size" -gt "$max_file_size" ]; then
        tail -n "$max_lines" "$events_file_path" > "${events_file_path}.tmp" && mv "${events_file_path}.tmp" "$events_file_path"
        echo "2.Truncated $events_file_path to the last $max_lines lines"
    fi
fi
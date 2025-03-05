#!/bin/bash

if [ "$#" -ne 4 ]; then
    echo "Usage: $0 framekm_folder metadata_folder framekm_short_folder free_space_threshold_GB"
    exit 1
fi

folder1="$1"
folder2="$2"
folder3="$3"
free_threshold_gb="$4"

free_threshold_bytes=$((free_threshold_gb * 1024 * 1024 * 1024))

current_free=$(df --output=avail -B1 /data | tail -n 1)

if [ "$current_free" -ge "$free_threshold_bytes" ]; then
    echo "Sufficient free space available: $(numfmt --to=iec $current_free) free."
    exit 0
fi

needed_free=$((free_threshold_bytes - current_free))
echo "Current free space: $(numfmt --to=iec $current_free)"
echo "Need to free approximately $(numfmt --to=iec $needed_free) bytes."

# Find files in folder1, printing the modification timestamp, file size, and full path.
# Sorting numerically ensures we remove the oldest files first.
files_to_remove=$(find "$folder1" -type f -exec stat -c '%Y %s %n' {} \; | sort -n)

freed=0
delete_count=0

while IFS= read -r line; do
    # Skip empty lines
    if [ -z "$line" ]; then
        continue
    fi
    
    if [ "$delete_count" -ge 50 ]; then
        echo "Reached deletion limit of 50 files. Stopping further deletions."
        break
    fi

    file_size=$(echo "$line" | awk '{print $2}')
    file_path=$(echo "$line" | cut -d' ' -f3-)
    
    # Ensure file_path is non-empty and actually a file
    if [ -z "$file_path" ] || [ ! -f "$file_path" ]; then
        continue
    fi
    
    basename_file=$(basename "$file_path")
    
    rm -f "$file_path" \
          "${folder2}/${basename_file}.json" \
          "${folder3}/${basename_file}"
    echo "Removed: $file_path and associated files."
    
    freed=$((freed + file_size))
    delete_count=$((delete_count + 1))
    
    if [ "$freed" -ge "$needed_free" ]; then
        break
    fi
done <<< "$files_to_remove"

echo "Freed $(numfmt --to=iec $freed) bytes after $delete_count deletions."

new_free=$(df --output=avail -B1 "$folder1" | tail -n 1)
echo "New free space: $(numfmt --to=iec $new_free)"

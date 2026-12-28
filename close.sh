# Removes the albums that ended before $1 (seconds since 1970). Makes two branches: "clean" has no history, so that nothing of them stays behind, and "taken" is a normal change.
gone=1
for lock in a/*/lock.json; do
  [ -f "$lock" ] || continue
  ends=$(sed -n 's/.*"ends": *\([0-9][0-9]*\).*/\1/p' "$lock")
  if [ -n "$ends" ] && [ "$ends" -le "$1" ]; then git rm -rq -- "$(dirname "$lock")"; gone=0; fi
done
[ $gone = 0 ] || exit 1
save() { git -c user.name="Photo album" -c user.email=album@localhost commit -qm "Photo album"; }
git checkout -q -b taken && save
git checkout -q --orphan clean && save

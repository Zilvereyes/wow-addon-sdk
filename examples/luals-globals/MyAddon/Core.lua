-- The game loads MyAddonDB, Frame.xml creates MyAddonFrame,
-- and OtherAddon_Greet comes from the AddOn that this one depends on.
function MyAddon_Show()
  print(MyAddonDB and MyAddonDB.greeting)
  OtherAddon_Greet()
  MyAddonFrame:Show()
end

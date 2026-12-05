WoWAddonSDKLoaderProbeResults = {}

function WoWAddonSDKLoaderProbeMark(name)
    WoWAddonSDKLoaderProbeResults[name] = true
    print("SDK loader probe: " .. name)
end

WoWAddonSDKLoaderProbeMark("toc:lua")

SLASH_WOWADDONSDKLOADERPROBE1 = "/sdkloaderprobe"
SlashCmdList["WOWADDONSDKLOADERPROBE"] = function()
    local names = {
        "toc:lua",
        "xml-script:direct-root-relative",
        "xml-script:direct-xml-directory-relative",
        "xml-script:nested-root-relative",
        "xml-script:nested-xml-directory-relative",
        "xml-include:root-relative",
        "xml-include:xml-directory-relative",
        "xml-include-script:root-relative",
        "xml-include-script:xml-directory-relative",
        "xml-lua-include:root-relative",
        "xml-lua-include:xml-directory-relative",
        "toc:family-variable",
        "toc:game-variable",
    }
    for _, name in ipairs(names) do
        local state = WoWAddonSDKLoaderProbeResults[name] and "LOADED" or "NOT LOADED"
        print("SDK loader probe: " .. name .. "=" .. state)
    end
    local version, build, date, interface = GetBuildInfo()
    print("SDK loader probe client: " .. tostring(version) .. " / " .. tostring(build)
        .. " / " .. tostring(date) .. " / interface " .. tostring(interface)
        .. " / project " .. tostring(WOW_PROJECT_ID))
end

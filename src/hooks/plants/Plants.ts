import {GPNContext} from "../../tsclasses/api.ts";

export function init(ctx: GPNContext) {
    ctx.events.on("engine:ready", () => {
        const plants = ctx.unsafe.engine.getSystemModule("chunks:///_virtual/Plants.ts")
        const projectiles = ctx.unsafe.engine.getSystemModule("chunks:///_virtual/Projectiles.ts")
        const proto = plants.Plants.prototype

        ctx.unsafe.hooks.wrapMethod({
            target: plants.plants,
            methodName: "loadPlantsInCard",
            handler: ({ args, thisArg, callNext }) => {
                const plantId = args[0]
                const disabledOnly = args[1] === true

                const plantLoad = Promise.resolve(callNext(...args))

                if (disabledOnly) {
                    return plantLoad
                }

                const plantProps = thisArg.getPlantProps(plantId)
                const projectileTypes = plantProps?.LoadProjectilesWithPlant
                if (!projectileTypes || projectileTypes.length === 0) {
                    return plantLoad
                }

                const projectileLoads = projectileTypes.map((type: string) => {
                    if (typeof type !== "string" || type.length === 0) {
                        return Promise.resolve()
                    }

                    return projectiles.projectileRes
                        .loadProjectile(type)
                        .catch((error: any) => {
                            console.warn(`Failed to load ${type}`, error)
                        })
                })

                return Promise.all([
                    plantLoad,
                    Promise.all(projectileLoads)
                ]).then(([plant]) => plant)
            }
        })

        plants.plants.SpecificPlantMintDuration = {}

        ctx.unsafe.hooks.wrapMethod({
            target: proto,
            methodName: "onLoad",
            handler: ({ args, thisArg, callNext }) => {
                const result = callNext(...args)

                for (let plantId = 0; plantId < thisArg.PlantFeatures.length; plantId++) {
                    const family = plants.plants.getPlantProps(plantId).Family

                    if (typeof family === "string" && family.length > 0 && thisArg.MintDuration[family] === undefined) {
                        thisArg.MintDuration[family] = 0
                    }
                }

                return result
            }
        })

        ctx.unsafe.hooks.wrapMethod({
            target: proto,
            methodName: "update",
            handler: ({ args, thisArg }) => {
                const deltaTime = args[0]
                const durations = thisArg.MintDuration

                for (const family of Object.keys(durations)) {
                    durations[family] -= deltaTime
                }

                const specificDurations: Record<string, number> = plants.plants.SpecificPlantMintDuration

                for (const [plant, time] of Object.entries(specificDurations)) {
                    const newTime = time - deltaTime

                    if (newTime <= 0) {
                        delete specificDurations[plant]
                    } else {
                        specificDurations[plant] = newTime
                    }
                }
            }
        })
    })
}